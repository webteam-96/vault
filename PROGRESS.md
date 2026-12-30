# PROGRESS
**Goal:** Build Vault (web application and mobile app) from the PRD.
**Done-condition (phase 1):** all 33 prototype screens click through in Chrome at desktop and phone sizes; build passes.
**Status:** All 6 phases built on web and API. Not launch-ready: needs SMS, hosting and the React Native app (see Not done). **Last updated:** 2026-12-29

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

- [x] Phase 5, release: trusted people and waiting period saved to the account; a family member's own view
  ("Shared with you"); report a death with a certificate; the owner's alert and cancel; reviewer sign-in on the web
  application (staff numbers in the server setting `Reviewers`); certificate check, two approvals by different
  reviewers, two trusted people must agree, pause, waiting period, release; the released sealed item opens on the
  family member's device with their own key. 84/84 API tests, 15/15 web tests. Verified in Chrome at 390x700 and
  1440x900 (whole journey with an owner, two family members and two reviewers), sweep of 102 pages clean.
  All demo data and the "Prototype controls" are removed.

- [x] Phase 6, partner dashboard: a firm (mobile number in the server setting `Partners`) signs in on the web
  application, adds client numbers, and sees a client as Active with a count of renewals due in 30 days only
  after that client allows it in the app (Home > Partner firms). Decline looks the same as no answer.
- [x] Leftovers: mark a loan repaid (and undo), delete a loan, delete account (fresh code needed; blocked while a
  death claim is open), upload "one more document" for a claim and the reviewer opens it.
  92/92 API tests, 15/15 web tests. Verified in Chrome at 390x700, 768 and 1440x900; sweep clean.

- [x] A trusted person who has not yet confirmed a reported death sees a red alert on Home that opens the
  confirm button; the press-and-hold button's text is readable again (it was dark on dark red). Chrome 390 and 1440.

- [x] Partner overview redesigned as a work page: renewals band, allowed / no answer split, clients to call (tel: link),
  who has not answered with a reminder to copy. Phone: menu in two rows, client table as cards. 93 API + 19 web tests; Chrome 360-1440.

- [x] Net worth (own minus owe, for the family and per person), Gold and Silver as separate kinds, bank loans next to loans
  with people (balance, EMI, reminders, sharing), adding a file by type > document > upload, and the app's Family page with
  tabs. 34/34 web tests, 101/101 API tests. Verified in Chrome at 390x700 and 1440x900 with sample data; the database
  upgrade on a copy of the old file. Not checked: the new pages against the real server, a real phone.

- [x] Photo reading made robust (sideways, upside down, tilted, dark, small card: 13 of 13 made-up test pictures), app menu,
  back button on every inner page, new sample names. 41/41 web, 101/101 API tests, Chrome at 390x700 and 1440x900.
  Not checked: real cards, a real phone.

## Not done
- Phase 4 still open: Aadhaar eSign (needs a provider), sending the link by SMS (needs a provider; the owner
  copies the link for now, and it is shown only once), editing a loan (delete and record again instead).
- Phase 5 still open: no message reaches anyone outside the app (the owner sees the alert only when they open
  the app; no SMS or email); "one more document" has no upload, the screen says to contact support; a family
  member who joins after an item was sealed gets their key copy only when the owner next opens their vault, so if
  the owner dies first that item cannot be opened by them; the reviewer's and partner's session is lost on
  reload; the "skip the wait" buttons exist only in Development.
- Phase 6 still open: partners and reviewers are numbers in server settings, not accounts with their own
  management screen. A partner can now name, edit and remove a client (the name is the firm's own label).
- React Native mobile app: not started (decision: web first).
- No SMS provider: the code is shown on screen in development; invites send no message.
- SQLite with EnsureCreated, no migrations: new tables are added to an old file, and the one new column (PartnerClients.Name) by hand in EnsureSchema; any other schema change needs a fresh database file. PostgreSQL not installed.
- Files are stored in the database row; move to object storage before launch.
- Animations seen as still frames only; not checked on a real phone. Camera capture not tested on a phone.

## Run
- Start the demo again: open `/vault/?reset` (or `web.html?reset`). Puts back the sample data and signs everyone out; no-server version only.
- Code card demo: `/otp.html` (482916 is accepted). Online: Vercel builds the no-server version from `master`.
- API: `cd api/Vault.Api && dotnet run` (http://localhost:5052). Tests: `cd api && dotnet test`.
- Web: `npm install`, `npm run dev` (proxies /api to the API). Tests: `npm test`. Build: `npm run build`.
- Sample names for staff logins (2026-12-24): 9000000001 Asha Patil, 9000000002 Rahul Verma, 9000000011 Nitin Mehta. Checked in Chrome and on the .NET server (old and empty database).
- 2026-12-24: Profile photo done (web and server). Fixed: adding a paper opened the name page; mobile choice switches were squashed. Checked in Chrome and on a copy of the old server database; not on a real phone.
- [x] Web application: owner login with the full mobile process (papers, loans, family, reminders, shared with me). Verified in Chrome
  at 1440x900 and 390x700: sign in, add and delete a sealed paper, record and delete a loan, switch to partner and back, sign out.
- 2026-12-24: Fixed "Cannot reach Vault" when the connection or the local server stopped after the page opened (no-server version): the sample data now loads with the page. Reproduced on the live site, fixed and checked locally with the network cut.
- 2026-12-24: Loan link page has Send on WhatsApp and Send by SMS (borrower number and message filled in; the owner presses send). Links checked in Chrome; not sent from a real phone.
- 2026-12-24: Loan tracker filter (lent or borrowed, and status), kept while moving between pages; totals stay for all loans. Checked in Chrome at 1440x900 and 390x700, light and dark.
- 2026-12-24: Mobile Home: the paper stack is now a slider (5 newest papers, then "See all"); swipe, arrows and dots. Checked in Chrome at 390x700 and in the desktop phone frame, light and dark, with touch events; not on a real phone.
- 2026-12-24: Fixed: the My vault search bar grew tall when the list was short (Business tab, search results). Now 44 px everywhere, with a search icon. Checked in Chrome on mobile, web, partner and reviewer pages.
- 2026-12-25: Mobile Home slider redesigned (centred cards coloured by paper type) and moves by itself every 4.5 s; stops on touch, hover, keyboard focus, the pause button and when the device asks for less motion. Checked in Chrome.
- 2026-12-25: Web application: own wide pages for Add an item (drop a file), Loan tracker (figures, filters, search, table) and Shared with me (one panel per person). Family page says "3 shared now, 5 kept for later". More sample papers shared with the sample owner. Checked in Chrome at 1440x900 and 390x700, light and dark; not on the .NET server.
- 2026-12-25: Mobile slider: long names no longer push text outside the card; pause button removed at the user's request (touch, hover and keyboard focus still stop it). Measured at 320, 390 and the desktop frame.
- 2026-12-28: Sample owner password is now `demovault2026` (no spaces). A browser with the old sample data moves to it at the next sign-in and keeps its data. Checked in Chrome: old data upgraded, fresh browser, mobile width; not on the .NET server.
- 2026-12-28: Family page shows the files each person can open (4, then "Show more") with a Give access page (tick files, now or later). "Add a paper" is now "Add a file". Check the details asks for the fields of the chosen document (src/doctypes.ts); older items keep their data. Checked in Chrome at 1440x900 and 390x700.
- 2026-12-28: Investments (web, mobile, .NET server): each person adds gold, funds, shares, deposits and more, and picks which family owner can see each one; the owner sees a family total, a split by type and one card per person. 5 new server tests (99 pass), 24 web tests. Checked in Chrome as son and father, and the server on a copy of the old database. The .NET server has no sample investments.
- 2026-12-28: Partner access in the owner's left panel (and the mobile account page): allow a firm, tick the files it can open, stop sharing. The partner opens them on the client's page. New server test (100 pass), 24 web tests, checked in Chrome as owner and partner. Not checked: the web pages against the real .NET server.
- 2026-12-28: "Check the details" reads the photo or PDF on the device and fills in what it finds; missing details are marked, and "Add another detail" adds any other. Password PDFs (e-Aadhaar) ask for the password. 30 web tests, 100 server tests; checked in Chrome with made-up samples (photo, text PDF, scanned PDF, locked PDF, blank picture). Not checked: real cards, a real phone.
- 2026-12-28: Family members page in the mobile app redesigned: summary card with invite, larger person cards.
- 2026-12-30: Family members has "All" (app) and "Give access to several members" (web): each file with every person under it, so one file goes to several people in one save. "Loans to pay" is now "Liabilities". 5 new web tests (46 pass); saved, reloaded and undone in Chrome. Not checked: against the real .NET server.
