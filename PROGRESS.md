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

- [x] Phase 2, lasting sign-in (IndexedDB, non-exportable keys) and sign out. Identity key pair per user.
- [x] Phase 3 core, real vault: per-item keys, items API (sealed body and file stored as ciphertext, 8 MB cap),
  family members API, change who sees an item, key copy wrapped for each chosen member (made when they join).
  13/13 web tests, 42/42 API tests. Verified in Chrome at 390x700 and 1440x900: sign-up, invite, sealed photo,
  smart PDF with reminder, reload stays signed in, sealed photo opens, member joins and gets key copy, access change,
  sign-out gate. Sweep: 34 routes x 3 widths, 0 issues, 0 console errors.

- [x] Phase 3 leftovers: edit details, delete an item (with confirm), search the vault, change password
  (current password or recovery key). 15/15 web tests, 50/50 API tests. Verified in Chrome at 390x700 and 1440x900.
- [x] Two separate links: mobile app (/) and web application (/web.html). README with run steps.

- [x] Phase 4, loans: record a loan, one-time link for the other person, confirm by code, dispute with a reason,
  repayment reminder. 70/70 API tests. Verified in Chrome at 390x700 and 1440x900. New tables are now added to an
  existing database file at start-up (no reset needed).

## Not done
- Phase 3 still open: release settings saved to the account, a family member's own view of items shared
  "now", delete account.
- Phase 4 still open: Aadhaar eSign (needs a provider), sending the link by SMS (needs a provider; the owner
  copies the link for now, and it is shown only once), editing or deleting a loan, marking a loan repaid.
- Phases 5 and 6: death claim and reviewer, release, partner. Those screens still run on demo data.
- The server keeps a member's wrapped key but no endpoint hands it out yet; that is the phase 5 release step.
- React Native mobile app: not started (decision: web first).
- No SMS provider: the code is shown on screen in development; invites send no message.
- SQLite with EnsureCreated, no migrations: a schema change needs a fresh database file. PostgreSQL not installed.
- Files are stored in the database row; move to object storage before launch.
- Animations seen as still frames only; not checked on a real phone. Camera capture not tested on a phone.

## Run
- API: `cd api/Vault.Api && dotnet run` (http://localhost:5052). Tests: `cd api && dotnet test`.
- Web: `npm install`, `npm run dev` (proxies /api to the API). Tests: `npm test`. Build: `npm run build`.
