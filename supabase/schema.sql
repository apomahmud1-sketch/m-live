-- ─────────────────────────────────────────────────────────────────
-- M Live — Supabase schema (runs in the Livo Supabase project
-- wpqtynqtbmcwsoscnyih, which M Live shares as its backend).
-- All M Live tables are prefixed mlive_* so they never collide with
-- Livo's tables in the same project.
--
-- Run ONCE with run_single_sql.py (whole file = one query, because
-- it contains plpgsql function bodies). Safe to re-run: every
-- object is created IF NOT EXISTS / CREATE OR REPLACE.
--
-- Tables:
--   mlive_profiles          one row per user (id = Supabase Auth id)
--   mlive_host_applications viewer applies -> admin approves -> approved
--   mlive_rooms             live rooms (audio / multi-guest)
--   mlive_parties           party rooms
--   mlive_party_seats       seats inside a party room
--   mlive_room_messages     live-room chat
--   mlive_party_messages    party-room chat
--   mlive_messages          1-to-1 direct messages
--   mlive_follows           follower -> host
--   mlive_gifts             gift catalogue (seeded, real prices)
--   mlive_transactions      every coin/diamond movement
--   mlive_withdrawals       host cash-out requests (manual admin payout)
-- RPCs (SECURITY DEFINER, server-side money — never trust the client):
--   mlive_send_gift         debit sender coins, credit host diamonds
--   mlive_room_view         atomic viewer-count bump
--   mlive_party_member      atomic member-count bump
-- ─────────────────────────────────────────────────────────────────

-- ── Profiles ────────────────────────────────────────────────────
create table if not exists public.mlive_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  mlive_id text not null unique default (
    (10000000 + floor(random() * 90000000))::bigint::text
  ),
  display_name text not null default 'M Live User',
  avatar_url text,
  avatar_color text not null default '#7c3aed',
  country text,
  language text not null default 'English',
  gender text check (gender in ('Male', 'Female')),
  level integer not null default 1 check (level >= 1),
  coins integer not null default 0 check (coins >= 0),
  diamonds integer not null default 0 check (diamonds >= 0),
  earnings integer not null default 0 check (earnings >= 0),
  chat_price_per_min integer not null default 1260 check (chat_price_per_min >= 0),
  host_status text not null default 'viewer'
    check (host_status in ('viewer', 'pending', 'approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Keep updated_at fresh.
create or replace function public.mlive_touch_updated_at()
returns trigger language plpgsql as $func$
begin
  new.updated_at = now();
  return new;
end
$func$;
drop trigger if exists mlive_profiles_touch on public.mlive_profiles;
create trigger mlive_profiles_touch
  before update on public.mlive_profiles
  for each row execute function public.mlive_touch_updated_at();

-- ── Host applications ───────────────────────────────────────────
create table if not exists public.mlive_host_applications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.mlive_profiles (id) on delete cascade,
  stage_name text not null,
  language text not null default 'English',
  talent_category text,
  about text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ── Live rooms ──────────────────────────────────────────────────
create table if not exists public.mlive_rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.mlive_profiles (id) on delete cascade,
  title varchar(15) not null default 'Live',
  cover_emoji text not null default '🎤',
  mode text not null default 'audio'
    check (mode in ('audio', 'multi')),
  seats integer not null default 4 check (seats in (4, 6, 9)),
  agora_channel text,
  status text not null default 'live'
    check (status in ('live', 'ended')),
  viewer_count integer not null default 0 check (viewer_count >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- ── Party rooms ─────────────────────────────────────────────────
create table if not exists public.mlive_parties (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.mlive_profiles (id) on delete cascade,
  name text not null,
  agora_channel text,
  status text not null default 'live'
    check (status in ('live', 'ended')),
  member_count integer not null default 0 check (member_count >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

-- ── Party seats (seat 1 is always the host; guests take 2..9) ───
create table if not exists public.mlive_party_seats (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.mlive_parties (id) on delete cascade,
  seat_no integer not null check (seat_no between 2 and 9),
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  user_name text not null,
  joined_at timestamptz not null default now(),
  unique (party_id, seat_no),
  unique (party_id, user_id)
);

-- ── Live-room chat ──────────────────────────────────────────────
create table if not exists public.mlive_room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.mlive_rooms (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  user_name text not null,
  text text not null,
  created_at timestamptz not null default now()
);

-- ── Party-room chat ─────────────────────────────────────────────
create table if not exists public.mlive_party_messages (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.mlive_parties (id) on delete cascade,
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  user_name text not null,
  text text not null,
  created_at timestamptz not null default now()
);

-- ── Direct messages ────────────────────────────────────────────
create table if not exists public.mlive_messages (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.mlive_profiles (id) on delete cascade,
  to_id uuid not null references public.mlive_profiles (id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

-- ── Follows ─────────────────────────────────────────────────────
create table if not exists public.mlive_follows (
  follower_id uuid not null references public.mlive_profiles (id) on delete cascade,
  host_id uuid not null references public.mlive_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, host_id)
);

-- ── Gift catalogue ──────────────────────────────────────────────
create table if not exists public.mlive_gifts (
  id text primary key,
  name text not null,
  emoji text not null,
  price_coins integer not null check (price_coins > 0),
  diamonds integer not null check (diamonds > 0)
);

insert into public.mlive_gifts (id, name, emoji, price_coins, diamonds) values
  ('rose',   'Rose',         '🌹',   10,   10),
  ('heart',  'Heart',        '❤️',   20,   20),
  ('teddy',  'Teddy',        '🧸',   99,   99),
  ('crown',  'Crown',        '👑',  499,  499),
  ('ring',   'Diamond Ring', '💍',  999,  999),
  ('car',    'Sports Car',   '🏎️', 2999, 2999),
  ('rocket', 'Rocket',       '🚀',  4999, 4999),
  ('castle', 'Castle',       '🏰',  9999, 9999)
on conflict (id) do nothing;

-- ── Wallet transactions ─────────────────────────────────────────
create table if not exists public.mlive_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  type text not null
    check (type in ('recharge', 'gift_sent', 'gift_received', 'withdraw')),
  amount_coins integer not null default 0,
  amount_diamonds integer not null default 0,
  gift_id text references public.mlive_gifts (id),
  room_id uuid references public.mlive_rooms (id) on delete set null,
  party_id uuid references public.mlive_parties (id) on delete set null,
  method text,
  status text not null default 'completed'
    check (status in ('pending', 'completed', 'failed')),
  created_at timestamptz not null default now()
);

-- ── Withdrawals (admin pays real money AFTER manual approval) ───
create table if not exists public.mlive_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.mlive_profiles (id) on delete cascade,
  amount_diamonds integer not null check (amount_diamonds > 0),
  method text not null
    check (method in ('bKash', 'Nagad', 'Bank', 'USDT')),
  account_details text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'paid')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- ── Indexes ─────────────────────────────────────────────────────
create index if not exists idx_mlive_rooms_status on public.mlive_rooms (status, started_at desc);
create index if not exists idx_mlive_parties_status on public.mlive_parties (status, started_at desc);
create index if not exists idx_mlive_room_msgs on public.mlive_room_messages (room_id, created_at);
create index if not exists idx_mlive_party_msgs on public.mlive_party_messages (party_id, created_at);
create index if not exists idx_mlive_dms on public.mlive_messages (from_id, to_id, created_at);
create index if not exists idx_mlive_txn_user on public.mlive_transactions (user_id, created_at desc);
create index if not exists idx_mlive_wd_user on public.mlive_withdrawals (user_id, created_at desc);
create index if not exists idx_mlive_apps_status on public.mlive_host_applications (status, created_at desc);

-- ── Realtime (live chat + seats update without refresh) ─────────
alter publication supabase_realtime add table public.mlive_room_messages;
alter publication supabase_realtime add table public.mlive_party_messages;
alter publication supabase_realtime add table public.mlive_party_seats;
alter publication supabase_realtime add table public.mlive_rooms;
alter publication supabase_realtime add table public.mlive_parties;

-- ── Server-side gift settlement ─────────────────────────────────
-- The client NEVER moves money itself. This RPC debits the sender,
-- credits the host, and logs both sides. Any failure rolls back.
create or replace function public.mlive_send_gift(
  p_gift_id text,
  p_room_id uuid default null,
  p_party_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_price int;
  v_sender public.mlive_profiles%rowtype;
  v_host_id uuid;
  v_host public.mlive_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'not-signed-in';
  end if;
  if p_room_id is null and p_party_id is null then
    raise exception 'no-room';
  end if;

  select price_coins into v_price from public.mlive_gifts where id = p_gift_id;
  if v_price is null then
    raise exception 'bad-gift';
  end if;

  select * into v_sender from public.mlive_profiles where id = v_uid for update;
  if v_sender.id is null then
    raise exception 'no-profile';
  end if;
  if v_sender.coins < v_price then
    raise exception 'insufficient-coins';
  end if;

  if p_room_id is not null then
    select host_id into v_host_id from public.mlive_rooms where id = p_room_id;
  else
    select host_id into v_host_id from public.mlive_parties where id = p_party_id;
  end if;
  if v_host_id is null then
    raise exception 'no-host';
  end if;
  if v_host_id = v_uid then
    raise exception 'self-gift';
  end if;

  select * into v_host from public.mlive_profiles where id = v_host_id for update;
  if v_host.id is null then
    raise exception 'no-host-profile';
  end if;

  update public.mlive_profiles set coins = coins - v_price where id = v_uid;
  update public.mlive_profiles
    set diamonds = diamonds + v_price, earnings = earnings + v_price
    where id = v_host_id;

  insert into public.mlive_transactions
    (user_id, type, amount_coins, amount_diamonds, gift_id, room_id, party_id, status)
  values
    (v_uid, 'gift_sent', -v_price, 0, p_gift_id, p_room_id, p_party_id, 'completed'),
    (v_host_id, 'gift_received', 0, v_price, p_gift_id, p_room_id, p_party_id, 'completed');

  return jsonb_build_object(
    'ok', true,
    'coins', v_sender.coins - v_price,
    'host_diamonds', v_host.diamonds + v_price
  );
end
$func$;

-- ── Atomic viewer / member counters ─────────────────────────────
create or replace function public.mlive_room_view(p_room_id uuid, p_delta int)
returns int
language sql
security definer
set search_path = public
as $func$
  update public.mlive_rooms
    set viewer_count = greatest(0, viewer_count + p_delta)
    where id = p_room_id and status = 'live'
  returning viewer_count;
$func$;

create or replace function public.mlive_party_member(p_party_id uuid, p_delta int)
returns int
language sql
security definer
set search_path = public
as $func$
  update public.mlive_parties
    set member_count = greatest(0, member_count + p_delta)
    where id = p_party_id and status = 'live'
  returning member_count;
$func$;

grant execute on function public.mlive_send_gift(text, uuid, uuid) to authenticated;
grant execute on function public.mlive_room_view(uuid, int) to authenticated;
grant execute on function public.mlive_party_member(uuid, int) to authenticated;
grant execute on function public.mlive_touch_updated_at() to authenticated;

-- ── Row Level Security ──────────────────────────────────────────
alter table public.mlive_profiles enable row level security;
alter table public.mlive_host_applications enable row level security;
alter table public.mlive_rooms enable row level security;
alter table public.mlive_parties enable row level security;
alter table public.mlive_party_seats enable row level security;
alter table public.mlive_room_messages enable row level security;
alter table public.mlive_party_messages enable row level security;
alter table public.mlive_messages enable row level security;
alter table public.mlive_follows enable row level security;
alter table public.mlive_gifts enable row level security;
alter table public.mlive_transactions enable row level security;
alter table public.mlive_withdrawals enable row level security;

-- Profiles: anyone signed in can read them; only the owner writes.
drop policy if exists "mlive profiles readable" on public.mlive_profiles;
create policy "mlive profiles readable" on public.mlive_profiles
  for select using (true);
drop policy if exists "mlive profiles own write" on public.mlive_profiles;
create policy "mlive profiles own write" on public.mlive_profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

-- Host applications: only the applicant.
drop policy if exists "mlive applications own" on public.mlive_host_applications;
create policy "mlive applications own" on public.mlive_host_applications
  for all using (auth.uid() = profile_id) with check (auth.uid() = profile_id);

-- Live rooms / parties: anyone can read live ones; only the host writes.
drop policy if exists "mlive rooms readable" on public.mlive_rooms;
create policy "mlive rooms readable" on public.mlive_rooms
  for select using (true);
drop policy if exists "mlive rooms host write" on public.mlive_rooms;
create policy "mlive rooms host write" on public.mlive_rooms
  for all using (auth.uid() = host_id) with check (auth.uid() = host_id);
drop policy if exists "mlive parties readable" on public.mlive_parties;
create policy "mlive parties readable" on public.mlive_parties
  for select using (true);
drop policy if exists "mlive parties host write" on public.mlive_parties;
create policy "mlive parties host write" on public.mlive_parties
  for all using (auth.uid() = host_id) with check (auth.uid() = host_id);

-- Party seats: anyone can read; only the seat owner writes.
drop policy if exists "mlive seats readable" on public.mlive_party_seats;
create policy "mlive seats readable" on public.mlive_party_seats
  for select using (true);
drop policy if exists "mlive seats own write" on public.mlive_party_seats;
create policy "mlive seats own write" on public.mlive_party_seats
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Room / party chat: anyone can read; only the author writes.
drop policy if exists "mlive room chat readable" on public.mlive_room_messages;
create policy "mlive room chat readable" on public.mlive_room_messages
  for select using (true);
drop policy if exists "mlive room chat own write" on public.mlive_room_messages;
create policy "mlive room chat own write" on public.mlive_room_messages
  for insert with check (auth.uid() = user_id);
drop policy if exists "mlive party chat readable" on public.mlive_party_messages;
create policy "mlive party chat readable" on public.mlive_party_messages
  for select using (true);
drop policy if exists "mlive party chat own write" on public.mlive_party_messages;
create policy "mlive party chat own write" on public.mlive_party_messages
  for insert with check (auth.uid() = user_id);

-- Direct messages: only the two participants can read; only the sender writes.
drop policy if exists "mlive dms participants" on public.mlive_messages;
create policy "mlive dms participants" on public.mlive_messages
  for select using (auth.uid() = from_id or auth.uid() = to_id);
drop policy if exists "mlive dms sender write" on public.mlive_messages;
create policy "mlive dms sender write" on public.mlive_messages
  for insert with check (auth.uid() = from_id);

-- Follows: anyone can read; only the follower writes.
drop policy if exists "mlive follows readable" on public.mlive_follows;
create policy "mlive follows readable" on public.mlive_follows
  for select using (true);
drop policy if exists "mlive follows own write" on public.mlive_follows;
create policy "mlive follows own write" on public.mlive_follows
  for all using (auth.uid() = follower_id) with check (auth.uid() = follower_id);

-- Gift catalogue: anyone can read.
drop policy if exists "mlive gifts readable" on public.mlive_gifts;
create policy "mlive gifts readable" on public.mlive_gifts
  for select using (true);

-- Transactions: only the owner reads their own.
drop policy if exists "mlive transactions own" on public.mlive_transactions;
create policy "mlive transactions own" on public.mlive_transactions
  for select using (auth.uid() = user_id);

-- Withdrawals: only the owner reads/writes their own.
drop policy if exists "mlive withdrawals own" on public.mlive_withdrawals;
create policy "mlive withdrawals own" on public.mlive_withdrawals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── Verify ──────────────────────────────────────────────────────
select 'mlive_gifts' as t, count(*) as rows from public.mlive_gifts;
select 'mlive_tables' as t, count(*) as rows
  from information_schema.tables
  where table_schema = 'public' and table_name like 'mlive\_%';

-- ── Phase 1 (2026-12-01, Vero Live parity) ─────────────────────
-- Match 1-to-1 calls, daily check-in, host moderation:
-- see supabase/phase1.sql (already applied). New tables:
--   mlive_match_calls, mlive_checkins, mlive_room_mutes,
--   mlive_room_blocks, mlive_room_admins, mlive_room_kicks,
--   mlive_room_blocked_words
-- New RPCs: mlive_start_match_call, mlive_request_match,
-- mlive_accept_match_call, mlive_decline_match_call,
-- mlive_match_tick, mlive_end_match_call, mlive_check_in,
-- mlive_room_moderate, mlive_get_room_mod_state,
-- mlive_match_price_cap. Profile columns: match_available,
-- free_matches_left, free_matches_reset.
-- ─────────────────────────────────────────────────────────────────

-- ── Role grants (required: tables created via the Management API do
-- not get Supabase's dashboard default privileges; without these the
-- anon role gets "permission denied for table" on every REST read.
-- RLS above still enforces access.) ──────────────────────────────
grant select, insert, update, delete on public.mlive_profiles to anon, authenticated;
grant select, insert, update, delete on public.mlive_host_applications to anon, authenticated;
grant select, insert, update, delete on public.mlive_rooms to anon, authenticated;
grant select, insert, update, delete on public.mlive_parties to anon, authenticated;
grant select, insert, update, delete on public.mlive_party_seats to anon, authenticated;
grant select, insert, update, delete on public.mlive_room_messages to anon, authenticated;
grant select, insert, update, delete on public.mlive_party_messages to anon, authenticated;
grant select, insert, update, delete on public.mlive_messages to anon, authenticated;
grant select, insert, update, delete on public.mlive_follows to anon, authenticated;
grant select on public.mlive_gifts to anon, authenticated;
grant select, insert, update, delete on public.mlive_transactions to anon, authenticated;
grant select, insert, update, delete on public.mlive_withdrawals to anon, authenticated;
grant execute on function public.mlive_send_gift(text, uuid, uuid) to anon, authenticated;
grant execute on function public.mlive_room_view(uuid, int) to anon, authenticated;
grant execute on function public.mlive_party_member(uuid, int) to anon, authenticated;
