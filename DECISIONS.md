# DECISIONS
- 2026-12-10: Phase 1 is a web prototype (React, Vite, Motion), shown in a phone frame, not React Native. Reason: fastest
  path to a clickable demo; tokens, copy and flows carry over. The React Native app starts in phase 2.
- 2026-12-10: Visual direction changed from the PRD's first proposal (cream paper, serif, brass) to steel cupboard green,
  white sharp-cornered paper and a lac-red seal, set in Anek Latin. Reason: the first proposal was the generic "premium
  AI" look; this one comes from how Indian families actually store papers, and Anek has matching Indian scripts.
- 2026-12-10: Lac red is used for the seal only. Disputed status uses a separate orange-red plus an icon and label.
- 2026-12-10: Plain CSS with tokens in `src/styles.css`, no Tailwind, and a 10-line hash router. Reason: 34 screens did
  not need more. Revisit when the real web application starts.
- 2026-12-10: OTP is one input, not six boxes, so paste and SMS autofill work natively.
- 2026-12-10: Prototype controls (owner does not respond, trusted person agrees, jump to release date) live in the
  screen list, outside the product UI, so no product screen contains fake buttons.
- 2026-12-10: The password never reaches the server, not even as a hash. The phone OTP proves who you are; the password
  only unwraps the vault key on the device. So the server holds no password verifier to steal or brute-force.
- 2026-12-10: One random vault key, wrapped twice (password, recovery key), AES-GCM, PBKDF2-SHA256 at 600,000 rounds.
  PBKDF2 because WebCrypto has it built in on every platform; move to Argon2id when a vetted build exists for web and
  React Native. The recovery key is 120 random bits shown as 24 Crockford base32 characters.
- 2026-12-10: .NET 10, not the PRD's .NET 8: this machine has SDKs 9 and 10 only, and 10 is the current LTS.
- 2026-12-10: SQLite for now because PostgreSQL and Docker are not installed. Dates are stored as UTC DateTime so
  queries behave the same on both.
- 2026-12-10: Controllers talk to the EF Core context directly; no service or repository layer yet. Two controllers did
  not need one. Add services when logic is shared between controllers.
- 2026-12-10: Sessions are random tokens stored as SHA-256 hashes, not JWTs, so they can be revoked and a database leak
  does not leak live sessions.
- 2026-12-10: Audit entries are append-only, enforced in the database context's save path and covered by a test.
- 2026-12-10: Stored keys cannot be overwritten (409). Replacing them would orphan every sealed item; changing a
  password will get its own endpoint that re-wraps the same vault key.
- 2026-12-11: Sealed-item release: every sealed item has its own key. The owner's vault key wraps it, and the owner's
  device wraps a copy for each chosen family member's public key (ECDH P-256 + HKDF + AES-GCM). The server stores that
  copy and will hand it out only at release. Rejected: Vault holding any key it could open.
- 2026-12-11: A member invited before they join has no public key, so their copy is made the next time the owner
  opens the vault after they sign up. Until then the item cannot be released to them.
- 2026-12-11: Web first, React Native after phase 3. The API and encryption carry over unchanged.
- 2026-12-11: The session is kept in IndexedDB as non-exportable CryptoKey objects so a reload does not sign out.
  Script on this origin could still use the keys, so XSS hardening (CSP) is required before launch.
- 2026-12-11: Changing the password re-wraps the same vault key on the device and replaces only that copy on the
  server. Sealed items, the recovery key and open sessions are untouched. The server cannot verify the new copy.
- 2026-12-11: Search runs on the device over loaded items: names and types of everything, and the contents of smart
  items only. The server never searches sealed items because it cannot read them.
- 2026-12-11: A loan's confirmation link is a random token kept only as a hash, like a session. With no SMS provider
  the owner gets the link once and sends it themselves. Confirming needs a code sent to the other person's phone;
  disputing does not, because a dispute never counts as money owed.
- 2026-12-11: One-time codes carry a purpose in their key, so a sign-in code cannot confirm a loan.
- 2026-12-11: The Aadhaar eSign button was removed rather than faked; the screen says it is not available yet.
- 2026-12-11: Reviewers are ordinary sign-ins whose mobile number is in the server setting `Reviewers`. No separate
  staff accounts until there are more than a handful of reviewers.
- 2026-12-11: A claim goes: raised (owner has 3 days to cancel) -> review -> waiting period -> released. The stage is
  worked out from dates when asked, so no background job is needed. The owner can cancel until release.
- 2026-12-11: Release needs a verified certificate, two approvals from two different reviewers, and two of the
  owner's trusted people agreeing (the claimant counts if trusted). With no trusted people set, nothing is released.
- 2026-12-11: The server hands a family member their copy of an "after death" item key only once the claim is
  released. Reviewers see the claim and the certificate, never vault items.
- 2026-12-11: Reviewers see a new claim at once but cannot act on it during the owner's 3 days.
- 2026-12-11: A partner firm is told nothing about a number it adds, not even whether that person uses Vault,
  until the person allows it in the app. A refusal looks the same as silence. Allowed firms get a count of reminders
  in the next 30 days, never titles or names.
- 2026-12-11: Deleting an account needs a fresh one-time code and is refused while a death claim is open, so a
  thief with an unlocked phone cannot quietly erase what the family was left. The audit trail is kept.
- 2026-12-11: A loan cannot be edited after recording, because the other person confirmed exact details. Delete it
  and record it again.

- 2026-12-11 — Design: moved to a calm dark theme after the user pointed to the Fold app (near-black ground, hairline cards, off-white primary button, colour only for meaning). Earlier light blue (DigiLocker-like) and steel-cupboard passes were rejected by the user. Papers, the recovery key and the death certificate stay white on purpose.

- 2026-12-11 — Design: the user picked "Design C: Wine" from four side-by-side samples (burgundy and rose gold, DM Serif Display + DM Sans, newest paper on a stack over a wine header) and asked for a light and dark switch. The dark-only Fold-style pass was rejected. Theme is a data-theme attribute on <html>, saved in localStorage, defaulting to the system setting. Home shortcut tiles were removed to match the chosen sample; the tab bar and bell cover the same places.

- 2026-12-18 — Demo: the user asked for a server-less HTML demo with dummy data, to share by link. Built as a second build of the same app (VITE_DEMO=1) whose API calls are answered in the browser by src/fake.ts, not as separate hand-written pages, so the demo cannot drift from the real screens. Output goes to docs/ for GitHub Pages. Files are capped at 1 MB there because localStorage is small.

- 2026-12-21 — Sample data: the user wanted both apps full of dummy data, in the server-less build and on the real server. The mobile app now opens the sample account by itself on the first visit (development and server-less builds only). The reviewer and partner samples are seeded on the real server by api/Vault.Api/Seed.cs, in Development only; the same list is in src/fake.ts and the two must be kept alike. The sample owner moved to 9811100031 so old half-size copies are not reused.

- 2026-12-21 — Partner clients: the user asked how a partner edits and deletes a client; there was no way. Added a client page with a name (the firm's own label, never shown to the client or filled in by Vault), a mobile number and Remove. Changing the number resets the client to "Invited", because a new number is a new person who has allowed nothing. Remove asks once on the page, not in a browser dialog. The test server now starts without sample data (SampleData=off): the seed had made four tests that count rows fail.

- 2026-12-22 — Code card (src/otp): built to the user's spec with the installed `motion` package and plain CSS, because the project has no Tailwind and the spec says to follow the project. Two props were added to the spec: `copy`, because the same card also confirms a loan and deletes an account, and `celebrate`, so deleting an account has no particles. While the red line fills the helper's place, "Resend" moves below the button.
- 2026-12-22 — Vercel builds the no-server version (vercel.json). The normal build needs the .NET API, which Vercel does not run, so "Send code" failed there with a 404.
- 2026-12-22 — Code card colours: the user asked for the app's theme, so the spec's blue became Wine and the card follows dark mode; green and red stay for the result. After success it opens the next page by itself at 2.7 s. The spec's Continue button was removed at the user's request; the green circle spins instead.
- 2026-12-23: The one-time code block has no box of its own (user request): inside the staff sign-in panel it made a box in a box. It sits directly on the page everywhere.
- 2026-12-23: Partner overview drops the four number tiles and the bar chart: each number appeared twice and the bars compared 1s and 2s. Lists of who to call and who to remind replace them. A client who declined still shows as "No answer yet", as before.
- 2026-12-24: Sample staff and sample family members have a name before they save one (Asha Patil, Rahul Verma, Nitin Mehta at Mehta and Rao); the user expects dummy data everywhere. The no-server version fills it in when the profile is read, so old browsers get it without a reset; the .NET server seeds the staff names in Development only. Real accounts still start with "Add your name".
- 2026-12-24: Old saved sample data gets the missing client names filled in once when it is read (fillNames in src/fake.ts), instead of a new storage key, because a new key would wipe what the user changed. A name the partner clears stays cleared.
- 2026-12-24: Profile photo (user request), in the mobile app and the web application. The browser cuts it to a 256 px JPEG before sending, so any camera photo fits and its location data is dropped. Stored unencrypted on the user row (100 KB limit, JPEG only) and returned only to that person; showing it to family or partners would need its own decision.
- 2026-12-24: "Your details" moved from /details to /profile. It had taken the address of the add-a-paper step, so adding or editing a paper opened the name page.
- 2026-12-24: The web application has a third login, "My vault" (user request): the owner does everything the mobile app does, with the same account. Only the overview and notifications are new (src/webowner.tsx); every other page is the mobile screen laid out wide in CSS, so the two apps cannot drift. web.html now opens on this login; #/partner and #/review are as before. An owner stays signed in after a reload, staff do not. Loan links made on the web open the mobile page, because the borrower has no web screens.
- 2026-12-24: Help text under fields and headings was cut in both apps (user request). Kept: warnings before deleting, the recovery key, the death-claim steps and the choices about who sees a paper.
- 2026-12-28: Investments are shared upward: the sharer picks from the owners who have them in their family list (Member rows), and only the sharer can edit. Saved readable like loans, not sealed, so totals can be shown. Values are typed by hand; no price feed.
- 2026-12-28: Identity documents ask only for the last 4 digits of Aadhaar (UIDAI rules on storing the full number). Aadhaar, PAN and voter ID ask for no date.
- 2026-12-28: Partners can open only ticked, unsealed files (a firm has no key). Stop sharing clears the list, and allowing again starts from nothing. Shared files open only as pictures or PDF; any other type is downloaded, so a file cannot run code in the reader's page.
- 2026-12-28: Documents are read with tesseract.js and pdf.js in the browser, served from our own site (about 7 MB, loaded only when a file is added), so no ID is sent to an outside service. English only. Only the last 4 digits of an Aadhaar number are ever taken.
- 2026-12-29: Net worth = value today of everything owned (plus money lent and not repaid) minus the balance left on loans and cards. The EMI never counts. A disputed loan counts on neither side. It is worked out in the browser (src/networth.ts), not stored.
- 2026-12-29: Bank loans are a separate table from loans between people: a bank does not confirm by link. "I paid this month's EMI" takes the whole EMI off the balance, though part is interest, and the page says so.
- 2026-12-29: When adding a file the person picks the document first. If the file reads as another document we suggest the change, never make it.
- 2026-12-29: A photo is read in passes: find which way is up, then crop to the words, straighten by the slope of the lines, even out the light, and read again. Slower (about 3 to 12 s) but it finds the details on ordinary phone photos.
- 2026-12-29: The sample data has new names (user request), so its key went up to vault-demo-4. The older data is left in the browser, unused.
