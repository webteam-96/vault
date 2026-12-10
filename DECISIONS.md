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
