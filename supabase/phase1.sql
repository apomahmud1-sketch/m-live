-- ─────────────────────────────────────────────────────────────────
-- M Live — Phase 1 (Vero Live parity): Match 1-to-1 video calls,
-- daily check-in + rewards, host moderation tools.
-- Run with run_single_sql.py (whole file = one query, because it
-- contains plpgsql bodies). Safe to re-run: IF NOT EXISTS /
-- CREATE OR REPLACE / DROP ... IF EXISTS throughout.
-- Money rule (same as mlive_send_gift): the client NEVER moves
-- money itself — all coin movement happens in these SECURITY
-- DEFINER RPCs.
-- ─────────────────────────────────────────────────────────────────

-- ── 1. Profile columns for Match ────────────────────────────────
alter table public.mlive_profiles
  add column if not exists match_available boolean not null default false;
alter table public.mlive_profiles
  add column if not exists free_matches_left integer not null default 3
    check (free_matches_left >= 0);
alter table public.mlive_profiles
  add column if not exists free_matches_reset date;

-- ── 2. Match calls (1-to-1 video) ──────────────────────────────
create table if not exists public.mlive_match_calls (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.mlive_profiles (id) on delete cascade,
  host_id uuid not null references public.mlive_profiles (id) on delete cascade,
  channel text not null,
  status text not null default 'ringing'
    check (status in ('ringing', 'active', 'declined', 'ended', 'no_answer', 'cancelled')),
  price_per_min integer not null default 0 check (price_per_min >= 0),
  free_match boolean not null default false,
  grace_seconds integer not null default 30,
  minutes_billed integer not null default 0 check (minutes_billed >= 0),
  coins_charged integer not null default 0 check (coins_charged >= 0),
  host_earned integer not null default 0 check (host_earned >= 0),
  end_reason text,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  check (caller_id <> host_id)
);
create index if not exists idx_mlive_match_caller
  on public.mlive_match_calls (caller_id, created_at desc);
create index if not exists idx_mlive_match_host
  on public.mlive_match_calls (host_id, created_at desc);
create index if not exists idx_mlive_match_status
  on public.mlive_match_calls (status, created_at desc);

-- ── 3. Daily check-ins ──────────────────────────────────────────
create table if not exists public.mlive_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  checkin_date date not null,
  day_number integer not null check (day_number between 1 and 30),
  coins_awarded integer not null check (coins_awarded >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, checkin_date)
);
create index if not exists idx_mlive_checkins_user
  on public.mlive_checkins (user_id, checkin_date desc);

-- ── 4. Room moderation ──────────────────────────────────────────
create table if not exists public.mlive_room_mutes (
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  muted_by uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create table if not exists public.mlive_room_blocks (
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  blocked_by uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create table if not exists public.mlive_room_admins (
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  granted_by uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create table if not exists public.mlive_room_kicks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  kicked_by uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_mlive_kicks_room_user
  on public.mlive_room_kicks (room_id, user_id, created_at desc);
create table if not exists public.mlive_room_blocked_words (
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  word text not null,
  created_by uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, word)
);

-- ── 5. Transaction types for check-in + match ───────────────────
alter table public.mlive_transactions
  drop constraint if exists mlive_transactions_type_check;
alter table public.mlive_transactions
  add constraint mlive_transactions_type_check
  check (type in ('recharge', 'gift_sent', 'gift_received', 'withdraw',
                  'checkin', 'match_sent', 'match_received'));

-- ── 6. Match price cap by host level ────────────────────────────
-- Lv 1-2: 300/min, Lv 3-5: 600/min, Lv 6-8: 1200/min, Lv 9+: 2400/min.
create or replace function public.mlive_match_price_cap(p_level int)
returns int
language sql
immutable
as $func$
  select case
    when p_level >= 9 then 2400
    when p_level >= 6 then 1200
    when p_level >= 3 then 600
    else 300
  end;
$func$;

-- ── 7. Match RPCs ───────────────────────────────────────────────
-- Shared start logic: creates a ringing call for a given host.
create or replace function public.mlive_start_match_call(p_host_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_caller public.mlive_profiles%rowtype;
  v_host public.mlive_profiles%rowtype;
  v_price int;
  v_free boolean := false;
  v_grace int := 30;
  v_call_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  if p_host_id is null or p_host_id = v_uid then
    raise exception 'bad-host';
  end if;

  select * into v_host from public.mlive_profiles where id = p_host_id for update;
  if v_host.id is null then
    raise exception 'no-host';
  end if;
  if v_host.host_status <> 'approved' or not coalesce(v_host.match_available, false) then
    raise exception 'host-unavailable';
  end if;

  -- Daily free-match reset (3 per day).
  update public.mlive_profiles
    set free_matches_left = 3, free_matches_reset = current_date
    where id = v_uid
      and (free_matches_reset is null or free_matches_reset < current_date);

  select * into v_caller from public.mlive_profiles where id = v_uid for update;
  if v_caller.id is null then
    raise exception 'no-profile';
  end if;

  v_price := least(
    coalesce(v_host.chat_price_per_min, 0),
    public.mlive_match_price_cap(coalesce(v_host.level, 1))
  );

  if v_caller.free_matches_left > 0 then
    v_free := true;
    v_grace := 120;
    update public.mlive_profiles
      set free_matches_left = free_matches_left - 1
      where id = v_uid;
  elsif v_caller.coins < v_price then
    raise exception 'insufficient-coins';
  end if;

  insert into public.mlive_match_calls
    (id, caller_id, host_id, channel, status, price_per_min, free_match, grace_seconds)
  values
    (v_call_id, v_uid, p_host_id, 'mlive-match-' || v_call_id,
     'ringing', v_price, v_free, v_grace);

  return jsonb_build_object(
    'ok', true,
    'call_id', v_call_id,
    'channel', 'mlive-match-' || v_call_id,
    'price_per_min', v_price,
    'free_match', v_free,
    'grace_seconds', v_grace,
    'host_name', v_host.display_name,
    'host_level', v_host.level,
    'free_matches_left', v_caller.free_matches_left - (case when v_free then 1 else 0 end)
  );
end
$func$;

-- Random match: the server picks an available approved host.
create or replace function public.mlive_request_match()
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_host_id uuid;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select id into v_host_id
    from public.mlive_profiles
    where host_status = 'approved'
      and coalesce(match_available, false)
      and id <> v_uid
    order by random()
    limit 1;
  if v_host_id is null then
    raise exception 'no-hosts-available';
  end if;
  return public.mlive_start_match_call(v_host_id);
end
$func$;

-- Host accepts a ringing call.
create or replace function public.mlive_accept_match_call(p_call_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_call public.mlive_match_calls%rowtype;
  v_caller public.mlive_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select * into v_call from public.mlive_match_calls where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'no-call';
  end if;
  if v_call.host_id <> v_uid then
    raise exception 'not-host';
  end if;
  if v_call.status <> 'ringing' then
    raise exception 'call-not-ringing';
  end if;
  update public.mlive_match_calls
    set status = 'active', accepted_at = now(), started_at = now()
    where id = p_call_id;
  select * into v_caller from public.mlive_profiles where id = v_call.caller_id;
  return jsonb_build_object(
    'ok', true,
    'call_id', v_call.id,
    'channel', v_call.channel,
    'price_per_min', v_call.price_per_min,
    'free_match', v_call.free_match,
    'grace_seconds', v_call.grace_seconds,
    'caller_id', v_call.caller_id,
    'caller_name', v_caller.display_name,
    'caller_level', v_caller.level
  );
end
$func$;

-- Host declines a ringing call.
create or replace function public.mlive_decline_match_call(p_call_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_call public.mlive_match_calls%rowtype;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select * into v_call from public.mlive_match_calls where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'no-call';
  end if;
  if v_call.host_id <> v_uid then
    raise exception 'not-host';
  end if;
  if v_call.status = 'ringing' then
    update public.mlive_match_calls
      set status = 'declined', ended_at = now(), end_reason = 'declined'
      where id = p_call_id;
  end if;
  return jsonb_build_object('ok', true);
end
$func$;

-- Settle one billed minute (called by the caller once per minute
-- after the grace period). If the caller cannot pay, the call is
-- ended server-side and the client is told to hang up.
create or replace function public.mlive_match_tick(p_call_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_call public.mlive_match_calls%rowtype;
  v_caller public.mlive_profiles%rowtype;
  v_host public.mlive_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select * into v_call from public.mlive_match_calls where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'no-call';
  end if;
  if v_call.caller_id <> v_uid then
    raise exception 'not-caller';
  end if;
  if v_call.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'call-not-active');
  end if;
  if v_call.price_per_min <= 0 then
    update public.mlive_match_calls
      set minutes_billed = minutes_billed + 1
      where id = p_call_id;
    return jsonb_build_object('ok', true, 'coins', 0, 'minutes_billed', v_call.minutes_billed + 1);
  end if;

  select * into v_caller from public.mlive_profiles where id = v_uid for update;
  if v_caller.coins < v_call.price_per_min then
    update public.mlive_match_calls
      set status = 'ended', ended_at = now(), end_reason = 'insufficient'
      where id = p_call_id;
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'coins', v_caller.coins);
  end if;

  select * into v_host from public.mlive_profiles where id = v_call.host_id for update;

  update public.mlive_profiles
    set coins = coins - v_call.price_per_min
    where id = v_uid;
  update public.mlive_profiles
    set diamonds = diamonds + v_call.price_per_min,
        earnings = earnings + v_call.price_per_min
    where id = v_call.host_id;
  update public.mlive_match_calls
    set minutes_billed = minutes_billed + 1,
        coins_charged = coins_charged + v_call.price_per_min,
        host_earned = host_earned + v_call.price_per_min
    where id = p_call_id;

  insert into public.mlive_transactions
    (user_id, type, amount_coins, amount_diamonds, status)
  values
    (v_uid, 'match_sent', -v_call.price_per_min, 0, 'completed'),
    (v_call.host_id, 'match_received', 0, v_call.price_per_min, 'completed');

  return jsonb_build_object(
    'ok', true,
    'coins', v_caller.coins - v_call.price_per_min,
    'minutes_billed', v_call.minutes_billed + 1
  );
end
$func$;

-- End a call (either side). Settles nothing extra — a partial
-- minute after the last tick is free.
create or replace function public.mlive_end_match_call(p_call_id uuid, p_reason text default 'ended')
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_call public.mlive_match_calls%rowtype;
  v_secs int := 0;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select * into v_call from public.mlive_match_calls where id = p_call_id for update;
  if v_call.id is null then
    raise exception 'no-call';
  end if;
  if v_call.caller_id <> v_uid and v_call.host_id <> v_uid then
    raise exception 'not-participant';
  end if;
  if v_call.status in ('ringing', 'active') then
    if v_call.started_at is not null then
      v_secs := greatest(0, extract(epoch from (now() - v_call.started_at))::int);
    end if;
    update public.mlive_match_calls
      set status = case when v_call.status = 'ringing' then 'cancelled' else 'ended' end,
          ended_at = now(),
          end_reason = p_reason
      where id = p_call_id;
  end if;
  return jsonb_build_object(
    'ok', true,
    'duration_sec', v_secs,
    'minutes_billed', v_call.minutes_billed,
    'coins_charged', v_call.coins_charged,
    'host_earned', v_call.host_earned,
    'status', v_call.status
  );
end
$func$;

-- ── 8. Daily check-in ───────────────────────────────────────────
-- Reward: 10 coins on day 1, +5 per streak day, capped at 100.
-- Streak wraps back to day 1 after day 30.
create or replace function public.mlive_check_in()
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_today date := current_date;
  v_yesterday int;
  v_streak int;
  v_coins int;
  v_exists boolean;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select exists (
    select 1 from public.mlive_checkins
    where user_id = v_uid and checkin_date = v_today
  ) into v_exists;
  if v_exists then
    return jsonb_build_object('ok', false, 'already_claimed', true);
  end if;

  select day_number into v_yesterday
    from public.mlive_checkins
    where user_id = v_uid and checkin_date = v_today - 1;
  v_streak := coalesce(v_yesterday, 0) + 1;
  if v_streak > 30 then
    v_streak := 1;
  end if;
  v_coins := least(10 + (v_streak - 1) * 5, 100);

  insert into public.mlive_checkins (user_id, checkin_date, day_number, coins_awarded)
  values (v_uid, v_today, v_streak, v_coins);

  update public.mlive_profiles set coins = coins + v_coins where id = v_uid;
  insert into public.mlive_transactions
    (user_id, type, amount_coins, amount_diamonds, status)
  values (v_uid, 'checkin', v_coins, 0, 'completed');

  return jsonb_build_object(
    'ok', true,
    'day', v_streak,
    'streak', v_streak,
    'coins', v_coins
  );
end
$func$;

-- ── 9. Room moderation ──────────────────────────────────────────
-- p_action: kick | mute | unmute | block | unblock | admin |
--           unadmin | add_word | remove_word
-- Host can do everything; room admins can kick / mute / unmute.
create or replace function public.mlive_room_moderate(
  p_room_id uuid,
  p_action text,
  p_user_id uuid default null,
  p_word text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_host_id uuid;
  v_is_host boolean := false;
  v_is_admin boolean := false;
  v_word text;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  select host_id into v_host_id from public.mlive_rooms where id = p_room_id;
  if v_host_id is null then
    raise exception 'no-room';
  end if;
  v_is_host := (v_host_id = v_uid);
  if not v_is_host then
    select exists (
      select 1 from public.mlive_room_admins
      where room_id = p_room_id and user_id = v_uid
    ) into v_is_admin;
  end if;
  if not v_is_host and not v_is_admin then
    raise exception 'not-moderator';
  end if;

  if p_action = 'kick' then
    if p_user_id is null or p_user_id = v_host_id then
      raise exception 'bad-user';
    end if;
    insert into public.mlive_room_kicks (room_id, user_id, kicked_by)
    values (p_room_id, p_user_id, v_uid);
  elsif p_action = 'mute' then
    if p_user_id is null then raise exception 'bad-user'; end if;
    insert into public.mlive_room_mutes (room_id, user_id, muted_by)
    values (p_room_id, p_user_id, v_uid)
    on conflict do nothing;
  elsif p_action = 'unmute' then
    if p_user_id is null then raise exception 'bad-user'; end if;
    delete from public.mlive_room_mutes
      where room_id = p_room_id and user_id = p_user_id;
  elsif p_action = 'block' then
    if not v_is_host then raise exception 'host-only'; end if;
    if p_user_id is null or p_user_id = v_host_id then
      raise exception 'bad-user';
    end if;
    insert into public.mlive_room_blocks (room_id, user_id, blocked_by)
    values (p_room_id, p_user_id, v_uid)
    on conflict do nothing;
    insert into public.mlive_room_kicks (room_id, user_id, kicked_by)
    values (p_room_id, p_user_id, v_uid);
  elsif p_action = 'unblock' then
    if not v_is_host then raise exception 'host-only'; end if;
    if p_user_id is null then raise exception 'bad-user'; end if;
    delete from public.mlive_room_blocks
      where room_id = p_room_id and user_id = p_user_id;
  elsif p_action = 'admin' then
    if not v_is_host then raise exception 'host-only'; end if;
    if p_user_id is null or p_user_id = v_host_id then
      raise exception 'bad-user';
    end if;
    insert into public.mlive_room_admins (room_id, user_id, granted_by)
    values (p_room_id, p_user_id, v_uid)
    on conflict do nothing;
  elsif p_action = 'unadmin' then
    if not v_is_host then raise exception 'host-only'; end if;
    if p_user_id is null then raise exception 'bad-user'; end if;
    delete from public.mlive_room_admins
      where room_id = p_room_id and user_id = p_user_id;
  elsif p_action = 'add_word' then
    if not v_is_host then raise exception 'host-only'; end if;
    v_word := lower(btrim(coalesce(p_word, '')));
    if v_word = '' or length(v_word) > 30 then
      raise exception 'bad-word';
    end if;
    insert into public.mlive_room_blocked_words (room_id, word, created_by)
    values (p_room_id, v_word, v_uid)
    on conflict do nothing;
  elsif p_action = 'remove_word' then
    if not v_is_host then raise exception 'host-only'; end if;
    delete from public.mlive_room_blocked_words
      where room_id = p_room_id and word = lower(btrim(coalesce(p_word, '')));
  else
    raise exception 'bad-action';
  end if;

  return jsonb_build_object('ok', true);
end
$func$;

-- Room moderation state (for the host panel + chat filtering).
create or replace function public.mlive_get_room_mod_state(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  return jsonb_build_object(
    'muted', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'user_name', p.display_name))
      from public.mlive_room_mutes m
      join public.mlive_profiles p on p.id = m.user_id
      where m.room_id = p_room_id
    ), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'user_name', p.display_name))
      from public.mlive_room_blocks m
      join public.mlive_profiles p on p.id = m.user_id
      where m.room_id = p_room_id
    ), '[]'::jsonb),
    'admins', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'user_name', p.display_name))
      from public.mlive_room_admins m
      join public.mlive_profiles p on p.id = m.user_id
      where m.room_id = p_room_id
    ), '[]'::jsonb),
    'words', coalesce((
      select jsonb_agg(w.word)
      from public.mlive_room_blocked_words w
      where w.room_id = p_room_id
    ), '[]'::jsonb),
    'kicked', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', k.user_id, 'user_name', p.display_name))
      from public.mlive_room_kicks k
      join public.mlive_profiles p on p.id = k.user_id
      where k.room_id = p_room_id
        and k.created_at > now() - interval '24 hours'
    ), '[]'::jsonb)
  );
end
$func$;

-- ── 10. Realtime (incoming match calls + kicks) ─────────────────
alter publication supabase_realtime add table public.mlive_match_calls;
alter publication supabase_realtime add table public.mlive_room_kicks;

-- ── 11. RLS + grants ────────────────────────────────────────────
alter table public.mlive_match_calls enable row level security;
alter table public.mlive_checkins enable row level security;
alter table public.mlive_room_mutes enable row level security;
alter table public.mlive_room_blocks enable row level security;
alter table public.mlive_room_admins enable row level security;
alter table public.mlive_room_kicks enable row level security;
alter table public.mlive_room_blocked_words enable row level security;

-- Match calls: only the two participants can read them.
-- (Rows are created by the RPCs, never by direct client insert.)
drop policy if exists "mlive match calls participants" on public.mlive_match_calls;
create policy "mlive match calls participants" on public.mlive_match_calls
  for select using (auth.uid() = caller_id or auth.uid() = host_id);

-- Check-ins: only the owner reads their own.
drop policy if exists "mlive checkins own" on public.mlive_checkins;
create policy "mlive checkins own" on public.mlive_checkins
  for select using (auth.uid() = user_id);

-- Moderation rows: anyone in the room can read them (room-scoped,
-- same as room chat). Writes go through mlive_room_moderate only.
drop policy if exists "mlive room mutes readable" on public.mlive_room_mutes;
create policy "mlive room mutes readable" on public.mlive_room_mutes
  for select using (true);
drop policy if exists "mlive room blocks readable" on public.mlive_room_blocks;
create policy "mlive room blocks readable" on public.mlive_room_blocks
  for select using (true);
drop policy if exists "mlive room admins readable" on public.mlive_room_admins;
create policy "mlive room admins readable" on public.mlive_room_admins
  for select using (true);
drop policy if exists "mlive room kicks readable" on public.mlive_room_kicks;
create policy "mlive room kicks readable" on public.mlive_room_kicks
  for select using (true);
drop policy if exists "mlive room words readable" on public.mlive_room_blocked_words;
create policy "mlive room words readable" on public.mlive_room_blocked_words
  for select using (true);

grant select, insert, update, delete on public.mlive_match_calls to anon, authenticated;
grant select, insert, update, delete on public.mlive_checkins to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_mutes to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_blocks to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_admins to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_kicks to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_blocked_words to anon, authenticated;

grant execute on function public.mlive_match_price_cap(int) to anon, authenticated;
grant execute on function public.mlive_start_match_call(uuid) to anon, authenticated;
grant execute on function public.mlive_request_match() to anon, authenticated;
grant execute on function public.mlive_accept_match_call(uuid) to anon, authenticated;
grant execute on function public.mlive_decline_match_call(uuid) to anon, authenticated;
grant execute on function public.mlive_match_tick(uuid) to anon, authenticated;
grant execute on function public.mlive_end_match_call(uuid, text) to anon, authenticated;
grant execute on function public.mlive_check_in() to anon, authenticated;
grant execute on function public.mlive_room_moderate(uuid, text, uuid, text) to anon, authenticated;
grant execute on function public.mlive_get_room_mod_state(uuid) to anon, authenticated;

-- ── Verify ──────────────────────────────────────────────────────
select 'mlive_match_calls' as t, count(*) as rows from public.mlive_match_calls;
select 'mlive_checkins' as t, count(*) as rows from public.mlive_checkins;
select 'mlive_tables' as t, count(*) as rows
  from information_schema.tables
  where table_schema = 'public' and table_name like 'mlive\_%';
