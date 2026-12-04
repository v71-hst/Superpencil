# Better responsive design

> Use when: one design has to work at several widths — making tablet and phone versions of a desktop page, checking a layout between its breakpoints, deciding how a screen reflows, or fixing a page that only works at one size.

## The idea

Responsive design is not three pictures of a page; it is one set of rules about what happens to each part as space shrinks or grows. Every region does one of a few things: it stretches, it wraps, it stacks, it scrolls, it collapses behind a control, or it disappears. Decide that per region, then draw two or three widths as proof. If the rules are right, the widths in between work without being drawn.

## Rules

1. **Content sets the breakpoints.** Narrow the layout until something breaks (a line gets too short, a row runs out of room); that width is a breakpoint. Common landing spots are around 640, 768, 1024 and 1280, but they are results, not a starting point.
2. **Design the extremes, check the middle.** Draw the smallest phone you support (360–390) and the standard desktop (1440). Add a tablet width (768–834) when the layout has more than two columns or a sidebar. Then think through 320, 1024 and 1920.
3. **Give every region a behaviour.**
   - *Stretch*: the main text column, inputs, images in a fluid grid.
   - *Wrap*: tag lists, button groups, card grids going from 4 to 2 to 1 across.
   - *Stack*: side-by-side columns become one column; decide the order on purpose (often picture after heading, action last).
   - *Scroll*: wide tables and code scroll sideways inside their own box; the page never scrolls sideways.
   - *Collapse*: navigation becomes a menu button or bottom bar; filters become a sheet; secondary columns move behind a tab.
   - *Drop*: decoration and truly secondary content can go; nothing the user needs to finish a task may.
4. **Fluid between breakpoints.** Containers use maximum widths and percentages, not fixed widths per breakpoint. A layout that snaps from one rigid picture to another is brittle.
5. **Type and spacing scale down, modestly.** Hero headlines roughly 64 → 40 → 32; body stays 16–18 everywhere. Section padding 96 → 64 → 48; side margins 80+ → 32 → 16–20. Keep the spacing ratios, lower the values.
6. **Touch changes the rules, not just the size.** At phone and tablet widths: targets 44 or larger, no hover-only content, the primary action reachable by thumb, forms in one column.
7. **Images need a plan.** Say how each one crops (cover with a focal point), when it changes aspect ratio (wide on desktop, squarer on phone) and when it is dropped.
8. **Navigation is the hardest part; settle it first.** Up to five destinations fit a bottom bar on a phone; more go behind a menu. The logo and the primary action stay visible at every width.
9. **Reorder with care.** Visual order should still match reading order. Moving the call to action above the description on a phone is fine; scattering a form's fields is not.
10. **Wide screens are a breakpoint too.** Past the content cap, the page gains margins, not line length. Decide whether backgrounds run full-bleed while content stays capped.

## Sizes to start from

- Frames: 390 × 844 (phone), 768 × 1024 or 834 × 1194 (tablet), 1440 × 900 (desktop). Content cap 1200–1280.
- Column counts for card grids: 1 at phone, 2 at tablet, 3–4 at desktop; gutters 16 / 24 / 24–32.
- Sidebar layouts: sidebar visible from about 1024 up, an icon rail or drawer at tablet, a bottom bar or menu at phone.
- Minimum comfortable text column about 280; maximum about 680.

## In Superpencil

- Build the desktop frame entirely with auto layout first. A frame made of fixed positions cannot be reflowed; fix that before making other sizes (load `import-cleanup` if it came from an import).
- Make each width a separate top-level frame: duplicate the desktop frame with the `duplicate` operation, set the new width, then change the properties that carry the behaviour: `layout` from horizontal to vertical for stacking, `"fill_container"` widths for stretching, smaller `gap` and `padding`, `enabled: false` on parts that drop.
- Keep content shared. Sections built from components stay in step across sizes: the phone frame uses the same card and button components with different container layout around them.
- Use a `Device` theme axis for values that change with width: `themes: { "Device": ["Desktop", "Tablet", "Phone"] }`, variables such as `page-margin`, `section-gap` and `hero-size` with a value per device, and `theme: { "Device": "Phone" }` on the phone frame. One variable edit then updates every size.
- Name frames by page and width (`Home / 1440`, `Home / 768`, `Home / 390`), place them side by side, and keep them together in a section.
- Write the rules down where the developer will see them: a `note` beside the frames listing each region's behaviour and the breakpoint widths.
- Stress-test between sizes: temporarily `update` a frame's width to 320, 600 or 1024, run `check_layout`, take a `screenshot`, then set it back. Auto-layout frames show you where the next breakpoint is.
- Importing an existing page at phone width (`import_html` with width 390) is a fast way to see how a live site currently behaves before redesigning it.
- For the code side (media queries, container queries, fluid type), load `to-code`.

## Check before you finish

- [ ] Each region of the page has a named behaviour (stretch, wrap, stack, scroll, collapse, drop) recorded in a `note`.
- [ ] `check_layout` is clean on every size, and on at least one in-between width.
- [ ] `screenshot` the sizes side by side: the same content, in a sensible order, on each.
- [ ] No horizontal page scroll at 320 wide; wide tables scroll inside their own frame.
- [ ] Body text is 16 or more on phone; targets are 44 or more on phone and tablet.
- [ ] Navigation and the primary action are present and reachable at every width.
- [ ] Shared values come from device-themed variables, not from separate literals per frame.
- [ ] Nothing a user needs was dropped on the smaller sizes.

## Common mistakes

- Shrinking the desktop design to phone width instead of reflowing it.
- Three unrelated designs for three widths, with different content and components.
- Hiding the navigation on phone and forgetting to give it a new home.
- A fixed-width container centred in the viewport at every size.
- Hero text that is still 64 px on a 390 px screen, or body text shrunk to 12.
- Carousels as the answer to every row that does not fit.
- Only designing the three "official" widths, so 1024 and 600 are broken.
