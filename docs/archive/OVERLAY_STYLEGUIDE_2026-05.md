# Queue/Add Overlay Styleguide (Derived From Player Screen)

Captured: 2026-05-22

This document extracts the established visual language from the player screen and applies it to the queue panel and Add browser overlays.

## Source Conventions From Player Screen

1. Surfaces and hierarchy:
- Large chassis surfaces are mostly neutral, with restrained vertical gradients.
- High-contrast dark surfaces are reserved for display/readout zones.
- Borders are mechanical (hard lines), not soft card shadows.

2. Button construction:
- Buttons are layered, not flat:
`outer shell -> accent fade bar -> accent pure bar -> light top edge -> cream face -> darker bottom edge`
- Buttons use compact radii and strong edge contrast.
- Pressed state is a subtle mechanical shift, not opacity fade only.
- Overlay buttons must keep the same layered DOM construction as player controls
  (separate child blocks for color bars and gray face/edges), not pseudo-element approximations.

3. Accent semantics:
- Cyan = queue select action.
- Green = add/commit action in the Add browser screen.
- Dark gray = neutral close/done behavior.
- Red = destructive clear behavior.
- Accent is concentrated in narrow bars, not full-button fill.

4. Text treatment for controls:
- Control text is lowercase.
- Semibold weight with consistent tracking (`~0.08em` to `0.10em`).
- Neutral label color (`--label-text`) on light control faces.

## Overlay Pass-2 Rules

1. Gradient usage:
- Keep gradients on structural surfaces (header/footer strips and list rows).
- Remove glossy/modern full-fill button gradients.
- Prefer subtle two/three-stop neutral gradients plus hard separators.

2. Button design:
- Queue/Add and navbar controls use one shared cassette-style button primitive.
- Same layered stack as player buttons, scaled for overlay density.
- Accent bars at top of button communicate action type.
- Queue bottom actions follow the player's two-row convention:
`label row (text + icon) above physical button row`.
- Queue top uses an asymmetric utility action pattern:
`icon button` on far left with a separate text label immediately to its right.
- On Add browser screens:
`add` (green) and `back` (neutral) live in the bottom bar at equal widths.

3. Button text style:
- Apply player-like typography to overlay controls:
`lowercase`, `semibold`, tracked letters, system-ui stack.
- Keep long labels readable with centered alignment and controlled wrapping.
 - For queue `select`/`close`, labels live in the label row (`select +`, `close x`), while button faces remain unlabeled.

4. Interaction behavior:
- Active press: slight downward translation + face darkening.
- No bouncy animations; keep physical/mechanical feel.
- Empty queue affordance: tapping anywhere in the queue tracklist area triggers the same action as Add.
- Queue summary strip (`Track X of Y` / total duration) is hidden when queue is empty.
- Add button should remain visible across steps and use disabled/dimmed state when not actionable.
- Intermediary folder-selection steps should not show the top back button.

5. Browser item affordances:
- Directory entries should use a folder-specific indicator (unicode folder or slash-style), not generic colored square badges.

## Applied In This Pass

1. Added shared `overlay-btn` primitive for queue/add/nav controls.
2. Mapped accent bars:
- cyan for queue `select`
- green for Add-screen `add`
- neutral dark gray for `close` / `done`
- red for queue `clear`
3. Added queue action label row in player-label style (`select +`, `close x`) above queue action buttons.
4. Moved queue clear action to top-left utility control with adjacent label.
5. Queue summary strip now hides for empty queues.
6. Add screen now keeps both `add` and `back` actions in the bottom action bar with equal widths.
7. Add-screen top back button is hidden during intermediary folder-selection steps.
8. Add button remains visible and becomes dim/disabled when not actionable.
9. Replaced folder row marker with a folder indicator (unicode) instead of blue square.
10. Kept overlay gradients but reduced them to supporting structure.
