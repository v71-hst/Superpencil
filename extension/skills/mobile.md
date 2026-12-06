# Better mobile screens

> Use when: designing screens for a phone — an iOS or Android app, a mobile game menu, a phone-sized web app — or adapting a desktop design to a hand-held screen.

## The idea

A phone screen is small, held in one hand, used in short bursts and operated with a thumb that covers what it touches. That changes the job: one task per screen, the important controls low where the thumb is, large targets, and almost nothing that depends on hover or precision. A good phone design feels like the platform it runs on, so people do not have to learn it.

## Rules

1. **One job per screen.** If a screen has two unrelated purposes, it is two screens with a link between them. Depth (push to a detail screen) is cheap on a phone; density is expensive.
2. **Respect the device's reserved areas.** Keep content out of the status bar at the top (about 47–59 on current iPhones, 24–32 on Android) and the home indicator at the bottom (34 on iPhone). Backgrounds run edge to edge; text and controls do not.
3. **Thumb zone decides placement.** The bottom third is easy, the top corners are hard. Primary actions, the tab bar and anything frequent sit low. The top holds titles and rare actions (back, close, settings).
4. **Targets are 44 × 44 at least** (48 on Android), with 8 or more between them. The visible shape can be smaller; the tappable frame around it cannot.
5. **Navigation is one of three patterns.** A bottom tab bar for 3–5 equal top-level places; a stack (push in, back out) inside each tab; a modal sheet from the bottom for a self-contained task that ends in Done or Cancel. Do not mix a tab bar with a hamburger menu.
6. **Text sizes are larger than on desktop.** Body 16–17, secondary 13–15, nothing below 12. Large titles 28–34. Line height about 1.3–1.45.
7. **Lists beat grids for anything read.** Rows of 56–72 with a leading image or icon, a title, one line of supporting text and a trailing value or chevron. Grids are for pictures.
8. **Forms: one column, the right keyboard, visible labels.** Labels above fields, fields 48–56 tall, the submit button fixed above the keyboard area. Split long forms into steps with progress.
9. **Design the states.** Loading (skeleton rows, not a lone spinner), empty (say why and offer the first action), error (what happened and how to retry), and offline if the app needs a network.
10. **Follow the platform where it has an opinion.** iOS: titles centred or large-left, back at top-left with a chevron, sheets with a grabber. Android: titles left, a floating action button for the main create action, system back. Pick one per design; do not blend.

## Sizes to start from

- iPhone: 390 × 844 or 393 × 852 (large: 430 × 932). Android: 360 × 800 or 412 × 915. Design at 1x; these are points/dp, not pixels.
- Side margins 16–20. Tab bar 49–56 content height plus the bottom inset. Top bar 44–56 plus the top inset.
- Corner radii: cards 12–16, sheets 16–28 on the top corners, buttons 10–14 or fully round.
- Mobile game menus: design landscape 844 × 390 too, and keep controls out of the notch side and the bottom corners where thumbs rest during play.

## In Superpencil

- One top-level frame per screen at the device size, `layout: "vertical"`, `clip: true`. Inside: a status-bar spacer frame of fixed height, the top bar, a content frame with height `"fill_container"`, then the tab bar with bottom padding equal to the home-indicator inset.
- A screen longer than the device: make the frame taller (height `"fit_content"`) and add a `note` saying it scrolls; keep bars as the first and last children so their place is clear. For a fixed button over scrolling content, use `layoutPosition: "absolute"` on the button's frame.
- Build the top bar, tab bar, list row, sheet and primary button as components with slots for what varies (the row's trailing content, the sheet's body). Give the tab item and button `states` for pressed and disabled.
- Make hit areas real: an `icon` of 24 sits inside a 44 × 44 frame with `alignItems` and `justifyContent` set to center.
- Lay the screens out left to right in flow order and connect them with `link` (`slide-left` into a detail, `"__back"` on back buttons, `slide-up` for sheets) so the user can tap through in Present mode.
- Use a themed variable set for light and dark (`themes: { "Mode": ["Light", "Dark"] }`) and show one key screen in both by setting `theme` on a duplicate.
- Group each flow in a section with `sections` (create) once the file has more than a dozen screens.

## Check before you finish

- [ ] `screenshot` each screen at its real size: nothing readable sits in the top or bottom inset.
- [ ] Every tappable thing is inside a frame at least 44 × 44 (`get_nodes` to read sizes).
- [ ] The main action of each screen is in the lower half.
- [ ] No text under 12; body text is 16 or 17.
- [ ] Loading, empty and error versions exist for the screens that fetch data.
- [ ] Back and close work in Present mode on every screen you linked.
- [ ] `lint_design` reports no overflowing text with the longest realistic content (long names, large prices, another language).

## Common mistakes

- A desktop layout shrunk to 390 wide: tiny text, side-by-side columns, hover-only controls.
- The primary button at the top-right corner, the farthest point from the thumb.
- Icon-only tab bars with no labels, or more than five tabs.
- Drawing a fake status bar and notch on every frame; a spacer is enough, and it does not ship.
- Cards inside cards inside a scroll view, eating the 390 px of width with nested padding.
- Centre-aligned lists and forms.
- Inventing a custom navigation pattern when a tab bar and a stack would do.
