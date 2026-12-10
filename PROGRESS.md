# PROGRESS
**Goal:** Build Vault (web application and mobile app) from the PRD.
**Done-condition (phase 1):** all 33 prototype screens click through in Chrome at desktop and phone sizes; build passes.
**Status:** Phase 2 of 6 mostly done (web and API); the React Native app is not started. **Last updated:** 2026-12-10

## Done
- [x] Phase 1, clickable prototype of all 33 screens. Verified in Chrome at 1440, 768 and 390x700.
- [x] Phase 2, encryption module (`src/crypto.ts`): vault key wrapped by password and by recovery key, seal/open. 9/9 tests.
- [x] Phase 2, API (`api/`, .NET 10, SQLite): OTP sign-up, sessions, key storage, append-only audit log. 23/23 tests.
- [x] Phase 2, screens 2 and 3 plus a new Unlock screen use the real API and encryption. Verified in Chrome: new sign-up,
  wrong code, key setup (1.6 s), unlock by password, wrong password, unlock by recovery key, no-session refusal.

## Not done in phase 2
- React Native mobile app: not started. The web app is still the only client.
- No SMS provider: in development the code is shown on screen; outside development sign-up returns 503 on purpose.
- PostgreSQL: not installed on this machine, so the API uses a SQLite file. No migrations yet (EnsureCreated).
- Session and vault key live in memory; a page reload signs the owner out.
- Screens 4 to 33 still run on in-memory demo data.
- Change password, sign out, and delete account do not exist yet.

## Known gaps carried from phase 1
- Animations checked as still frames only; not reviewed on a real phone. Haptics and reduced motion untested.
- Not built: dark theme, swipe between vault tabs, per-tab scroll memory. File-upload paths not click-tested.

## Next
- Phase 3, vault: items API and sealed upload. Blocked on one PRD question: how a family opens a sealed item after release.

## Run
- API: `cd api/Vault.Api && dotnet run` (http://localhost:5052). Tests: `cd api && dotnet test`.
- Web: `npm install`, `npm run dev` (proxies /api to the API). Tests: `npm test`. Build: `npm run build`.
