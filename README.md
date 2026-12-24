# Vault

A private family vault. A person (the **owner**) keeps important papers, policies and loans in it, and chooses
which family member sees each one: now, or only after the owner's death.

## The two apps

| App | Link (on this computer) | Who uses it |
|---|---|---|
| Mobile app | http://localhost:5179/ | Owner, family member, borrower |
| Web application | http://localhost:5179/web.html | Vault owner and family, partner (CA firm), Vault reviewer |

Both talk to one **API** (the server, http://localhost:5052), which stores the data.

## Start it (every time)

You need two terminal windows, both opened in this folder.

1. Terminal 1, the API: `cd api/Vault.Api` then `dotnet run`. Wait for "Now listening on: http://localhost:5052".
2. Terminal 2, the apps: `npm run dev -- --port 5179`. Wait for "Local: http://localhost:5179/".
3. Open the two links above in Chrome.

First time only, before step 2: `npm install`.
To stop: press Ctrl+C in each terminal.

## Try the mobile app

1. Get started, enter any 10-digit mobile number that starts with 6, 7, 8 or 9.
   No SMS is sent yet: the 6-digit code is shown on the screen. Type it in.
2. Set a password. Write down the recovery key and tick the box. Without the password or the recovery key,
   nobody (not even Vault) can open sealed items.
3. Family, Invite a family member.
4. The plus button: take a photo, upload a file or write a note. Choose who sees it. Then choose
   **Seal it** (locked on your device, Vault cannot read it) or **Keep it smart** (Vault can read it, so it can remind you).
5. Reload the page: you are still signed in. Sign out is at the bottom of Home.
6. Loans, Record a loan. Copy the link it gives you and open it (in another tab) to confirm or dispute the loan
   as the other person. The confirmation code is shown on the screen.

The list on the left (or "All screens" on a phone) jumps to any of the 33 screens.

## What is real and what is a demo

- Real and saved: sign-up, password and recovery key, vault items, family members, who sees each item, loans and
  the other person's confirm/dispute page, release settings, reporting a death, the reviewer's check and release.
- Also real: the partner dashboard, marking a loan repaid, deleting a loan, deleting the account.
- Nothing is demo data any more. What is missing for a real launch is listed in `PROGRESS.md` under "Not done".

## Trying the release journey

1. Sign up two family members first (two other mobile numbers), then the owner. The owner invites both, shares an
   item "After my death", and picks both as trusted people under Family > Release settings.
2. Sign in as a family member, open "Shared with you" and report the death with any photo as the certificate.
3. The owner now sees a red alert on Home and can cancel. To continue instead, open the web application and sign in
   as a reviewer with 9000000001 (the staff numbers are in `api/Vault.Api/appsettings.Development.json`).
4. Press "Development only: skip the wait", verify the certificate and approve. Sign out, sign in as 9000000002.
   The second approval stays blocked until the other trusted family member agrees in the mobile app.
5. After the second approval, skip the waiting period. The family member can now open the released item.

## Folders

- `src/` the two apps (React + TypeScript). `src/crypto.ts` is the encryption.
- `api/` the server (.NET, SQLite database file `api/Vault.Api/vault.db`).
- `PROGRESS.md` what is done and not done. `DECISIONS.md` why things were built this way.

## Checks

- `npm test` (encryption), `npm run build`, and `cd api && dotnet test` (server).

## Trying the partner dashboard

1. Open the web application, choose Partner dashboard and sign in with 9000000011 (set in
   `api/Vault.Api/appsettings.Development.json` under `Partners`).
2. Add the mobile number of an owner you signed up. It shows as "Invited".
3. In the mobile app, sign in as that owner. Home shows the firm's request. Allow it.
4. Back on the dashboard press Refresh: the client is "Active" with the number of renewals due in 30 days.

## Showing a demo

On the mobile app's Welcome screen press "See a demo with sample data". It opens a sample account (Mahesh Joshi)
with 6 papers, 3 family members and 5 loans. The data is real and saved in the local database; pressing the button
again opens the same account. The button exists only when you run the app with `npx vite` (development).
To sign in to it by hand: mobile 9811100031, password `demo vault 2026`.

## The demo build (no server)

`npm run build:demo` writes a version of both apps into `docs/` that needs no API and no database. Every call is
answered inside the browser by `src/fake.ts`, which follows the same rules as the real API and keeps its data in the
browser's localStorage. It starts with sample claims, clients and a shared paper; "See a demo with sample data" on the
Welcome screen adds a full sample owner. "Reset the demo data" in the screen list starts it again.

- Try it locally: serve the `docs` folder with any static server, or run `npx vite --mode demo`.
- Put it online: `docs/` is ready for GitHub Pages (Settings, Pages, branch `master`, folder `/docs`).
- Sign-in numbers are the same: reviewers 9000000001 and 9000000002, partner 9000000011. Codes show on screen.
- The normal build (`npm run build`) does not contain the fake server.
