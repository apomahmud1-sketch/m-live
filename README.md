# M Live — video live app (Expo / React Native)

> M Live — video live app like Chamet. Only approved hosts go live.
> Gift, coin, diamond, wallet and withdraw are included. Party rooms, gifts, chat.

**Status 1 December 2026 — professional rebuild:** the prototype is gone.
No demo/fake data anywhere in the app. Everything is real data from Supabase
(shared Livo project, all M Live tables prefixed `mlive_*`), with honest empty
states when there is nothing to show. Google sign-in is real (Supabase Auth).
Live video is real Agora (token server shared with Livo). Gift money moves
server-side only (RPC), so the client can never mint coins.

---

## What is real now

- **Login** — real Supabase Google OAuth (`mlive://auth-callback`), 18+ checkbox
  starts **unchecked**, looping video background, real Terms / Privacy screens.
- **Home** — live rooms from `mlive_rooms` + host profiles. Discover / Friends /
  Nearby tabs actually filter. Honest "No hosts are live right now" empty state.
- **Live Room** — real Agora video, real chat (Realtime), real gifts from the
  `mlive_gifts` catalogue, real viewer counter. Host controls are real
  (mic, switch camera, beauty, End live). No fake PK battle, no fake scores.
- **Party** — real parties from `mlive_parties`; Party Room seats are real
  (`mlive_party_seats`), tap to take / leave a seat, real chat + gifts.
- **Go Live** — approved hosts only; creates a real `mlive_rooms` row.
- **Host apply** — writes a real `mlive_host_applications` row; status is read
  from the database. No "simulate approval" button — approval happens in the
  Mother Panel (Supabase), not in the app.
- **Wallet** — real coins / diamonds from the profile. Withdraw writes a real
  `mlive_withdrawals` row (bKash / Nagad / Bank / USDT, manual admin payout).
  Recharge packs are shown **disabled** with an honest "coming soon" note —
  in-app payments are not wired yet (Play Billing setup, a store-console job).
- **Profile** — real name, real 8-digit M Live ID (tap to copy), real
  Friends / Following / Fans counts, edit profile writes to the database.
  Real sign-out.
- **Messages** — real DM threads from `mlive_messages`, real send.
- **Settings** — real language stored on the profile, Terms / Privacy, support
  email apomahmud1@gmail.com.

## Backend (Supabase — shared Livo project)

- Project: `livo` (`wpqtynqtbmcwsoscnyih.supabase.co`). M Live uses only
  `mlive_*` tables, so the two apps never share rows.
- `supabase/schema.sql` — the whole backend: 12 tables, 8 seeded gifts
  (Rose 10 … Castle 9,999), 4 RPCs, RLS on every table, role grants, Realtime.
  Already applied and verified live (1 Dec 2026).
- RPCs (SECURITY DEFINER, server-side money): `mlive_send_gift`,
  `mlive_room_view`, `mlive_party_member`. No client-side coin minting.
- Auth redirect allowlist includes `mlive://**` (Google OAuth callback).

## Live video (Agora)

- App ID `ac11cdc3f22b4f86bb2fceab3820b8d7` (shared Livo Agora project).
- Tokens from the shared token server https://livo-token-server.onrender.com
  (Render Free — sleeps, first call can take 30–60s; the app retries).
- **Known blocker:** live join has never succeeded on Livo (err=110 invalid
  token) — prime suspect is the Agora App Certificate in Render not matching
  this Agora project. The fix needs the user's phone: Agora Console → copy the
  Primary Certificate → paste into Render env → restart → retest. M Live uses
  the same App ID + token server, so its real video join will likely also fail
  with err=110 until that certificate is fixed. The app shows an honest error
  + Retry instead of fake video.

## Build locally (no Expo login needed)

```bash
./mlive-local-build.sh debug    # writes app/build/outputs/apk/debug/app-debug.apk
```

Script: `~/workspace/mlive-local-build.sh` (prebuild → Gradle 8.10.2,
JDK 17, Android SDK in `~/workspace/android-sdk`, local-maven for offline
deps). Debug APK is debug-signed — uninstall any older M Live first.

## What still needs a real phone to confirm

- Google sign-in end-to-end on the APK.
- Live video join (blocked until the Agora certificate is fixed — see above).
- Host apply → approve → go live flow.
- Gift settlement on a real device.
- Recharge (Play Billing not yet set up — store-console job).

## Project structure

```
m-live-apk-project/
├── App.js                  # Auth gate + tabs (Home/Party/+/Messages/Profile)
├── app.json                # name M Live, package com.mlive.app, version 1.0.0 (code 2)
├── eas.json                # preview = APK, production = AAB
├── package.json            # Expo SDK 52, React Navigation, react-native-agora, @supabase/supabase-js
├── mlive-local-build.sh    # (in ~/workspace) local Android debug build, no Expo login
├── PLAY_STORE_LISTING.md
├── PRIVACY_POLICY.md       # real support email apomahmud1@gmail.com, 1 Dec 2026
├── TERMS.md                # same
├── supabase/
│   └── schema.sql          # 12 mlive_* tables, 8 gifts, 4 RPCs, RLS, grants
├── assets/                 # icon.png, splash.png, login-bg.mp4, login-poster.jpg
└── src/
    ├── config.js           # TOKEN_SERVER_URL, gifts fallback, colors, languages
    ├── store.js            # real session/profile/gifts/follows, RPC gift send
    ├── agora/
    │   ├── LiveVideo.js    # real Agora engine (lazy require, honest errors)
    │   └── token.js        # token fetch with retries, stable numeric uid
    ├── supabase/client.js  # Supabase client (anon key, AsyncStorage auth)
    ├── components/
    │   ├── GiftBar.js      # real gift grid + server-side send
    │   └── RoomChat.js     # real room/party chat (Realtime + polling backup)
    └── screens/
        ├── LoginScreen.js  LegalScreen.js  HomeScreen.js  LiveRoomScreen.js
        ├── PartyScreen.js  PartyRoomScreen.js  GoLiveScreen.js
        ├── HostApplyScreen.js  WalletScreen.js
        ├── ProfileScreen.js  MessagesScreen.js  SettingsScreen.js
```

## Verified 1 Dec 2026

- ✅ `npx expo export --platform android` succeeds (3.68 MB Hermes bundle).
- ✅ `expo config` validates with zero errors.
- ✅ Supabase: 12 `mlive_*` tables, 8 gifts, 4 RPCs — verified live via SQL.
- ✅ Anon REST read verified: gifts return all 8 rows; live rooms return `[]`
  (honest empty — no one is live yet).
- ✅ Token server `/health` → `{ok:true, configured:true}`.
- ✅ Auth redirect allowlist includes `mlive://**`.
- ✅ No demo data in the app (grep verified); no fake coin minting.
- ⏳ Local Android debug build — **DONE 1 Dec 2026**: `M-Live-v1.0.0-debug-2026-12-01.apk`
  (362 MB, versionCode 2, label "M Live", debug-signed — uninstall any older
  M Live first). Drive: https://drive.google.com/file/d/1ZxepI_RJv6iKaYbgAPiN0Xqf5oPN20zK/view
  (MD5 `240845246adf561cd82ab9422af87ef2`, verified).
- ❌ Not tested on a real phone yet (no phone available to this agent).
