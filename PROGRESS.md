# PROGRESS
**Goal:** Build Vault (web application and mobile app) from the PRD.
**Done-condition (phase 1):** all 33 prototype screens click through in Chrome at desktop and phone sizes; build passes.
**Status:** Phase 1 of 6 done. **Last updated:** 2026-12-10

## Done
- [x] Phase 1, clickable prototype. Verified in Chrome: 34 routes x 3 widths (1440, 768, 390x700) with 0 overflow,
  0 console errors, one h1 each; full click-through of sign-up, add sealed item, loan confirm, claim cancel,
  reviewer approvals, release and partner invites all passed.

## Next
- Phase 2, foundations: needs answers to the open questions in the PRD (owner web access, sealed-item release, alert window).

## Known gaps
- Animations checked as still frames only; not yet reviewed on a real phone. Haptics untested (desktop has none).
- Not built: dark theme, swipe between vault tabs, per-tab scroll memory.
- File upload path (Add an item, certificate) not click-tested; the sample-certificate button was used instead.
- Data is in memory and resets on reload. No backend exists yet.

## Run
`npm install`, then `npm run dev`. Check scripts used are not in the repo; screenshots are in `.webcheck/` (ignored).
