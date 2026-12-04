# Better component kits

> Use when: building or extending a set of reusable components — turning repeated layers into components, designing buttons / inputs / cards as a system, setting up a shared library file, or composing screens from an existing kit.

## The idea

A component is a promise: this thing looks and behaves the same everywhere, and changing it once changes it everywhere. A kit is worth having when it is small, when every part has a clear job, and when variation is handled by a few deliberate switches (a state, a slot, an override) rather than by a new component for every case. The test of a kit is not how it looks on its own page but how fast a new screen can be assembled from it without detaching anything.

## Rules

1. **Extract, do not speculate.** Make a component the second or third time something repeats, from the real instances. A kit designed up front in the abstract is full of parts nobody uses and missing the ones screens need.
2. **Compose from small to large.** Basics first (icon button, button, input, badge, avatar, divider), then pieces built from them (form field = label + input + hint, list row, card header), then patterns (dialog, table, navigation). Larger components contain instances of smaller ones, not copies.
3. **Variation by mechanism.**
   - Different content (label, icon, picture): an override on the instance.
   - Different interaction moment (hover, pressed, focused, disabled, selected, loading): a state.
   - A region whose contents differ per use (card body, dialog actions, row trailing area): a slot.
   - A different job (primary vs destructive button, text input vs select): a separate component.
4. **Every interactive component has its states** before it is used: default, hover, pressed, focus, disabled. Inputs add filled, error. Design them side by side so the steps between them are even.
5. **Components resize sensibly.** Auto layout inside, hug or fill decided on purpose: a button hugs its label, an input fills its container, a card fills width and hugs height. Test each with short, long and missing content.
6. **Everything is a token.** No literal colours, radii or spacing inside a component; all come from variables. That is what lets the whole kit re-theme.
7. **Names are an interface.** `Button/Primary`, `Button/Ghost`, `Field/Text`, `Row/Player`: category first, then kind. Name the inner layers too (`Label`, `Icon`, `Body`), because overrides and slots are addressed by those layers.
8. **Keep the set small.** Three button kinds, two sizes. Before adding a component, try an existing one with an override or a slot. Delete what has no instances.
9. **A kit has a home.** One area of the file (or its own file) holds every component, grouped by category, each shown with its states and one realistic usage. Screens hold instances only.
10. **Never detach to fix.** If a screen needs something the component cannot do, change the component (add a slot or a state) so the next screen benefits too.

## Sizes to start from

- Control heights on a shared scale: 28 / 32 / 40 / 48. A button and an input of the same size are the same height, so they sit in a row.
- Horizontal padding about 0.4 × height for buttons (12–16 at height 32–40); icon size 16 at small sizes, 20 at large.
- One radius scale (for example 4 / 8 / 12 / full) used by the whole kit.
- Focus ring: 2 px, 2 px offset, in the accent colour, identical on every focusable component.

## In Superpencil

- Any node becomes a component with `reusable: true`. Use the `instantiate` operation to place it; nodes inside an instance are addressed as `<instanceId>/<childId>`, and an `update` on such an id is stored as an override.
- Start every task with `list_components` and `get_variables`. If the file has a kit, your job is to use it: instantiate, override, fill slots. Add to it only when nothing fits.
- **States**: `states: { "hover": { "root": {...}, "descendants": { "<child>": {...} } }, ... }` on the component. An instance picks one with `state`. Hover and pressed play automatically in Present mode; other names (selected, error, loading) are set per instance.
- **Slots**: a frame inside the component with `slot: []`, or with a list of suggested component ids. Fill it from the instance through `overrides` with a `children` array. One card with a body slot replaces five card variants.
- **Libraries**: keep a shared kit in its own file and bring it into others with `imports: { "kit": "./kit.spen" }`. Its components appear in `list_components` as `kit:<id>` and are edited only in the library file.
- Lay the kit out in its own section (`create_section`, named "Kit" or "Components"): one labelled row per component showing each state as an instance with `state` set, and hide it with `focus_sections` while working on screens.
- To convert repeats: make the best copy the component, then `replace` the other copies with `ref` instances carrying their content as overrides, all in one `apply_operations` batch.
- Custom marks and icons used more than once (`insert_svg` output) should be components too.

## Check before you finish

- [ ] `list_components`: no near-duplicates, no component with zero instances that is not part of the kit's intended set.
- [ ] Each interactive component has hover, pressed, focus and disabled, visible on the kit page.
- [ ] Each component survives a long label, a short label and missing optional content (`check_layout` on test instances).
- [ ] `lint_design` finds no literal colours inside components.
- [ ] Same-size controls share a height; radii come from the scale.
- [ ] Screens contain instances, not detached copies, of anything the kit provides.
- [ ] Layer names inside components describe their role.

## Common mistakes

- A component per combination (ButtonPrimaryLargeIconLeftDisabled) instead of states, overrides and slots.
- Copy-pasted "components" that are ordinary frames, so a restyle means editing fifty places.
- Fixed widths inside components, so a longer label overflows.
- States that change size or shift layout (a heavier font on hover, a border that adds 1 px).
- Building a huge kit before a single real screen exists.
- Unnamed inner layers (`Frame 12`), which make overrides guesswork.
- Editing an instance heavily when the component itself should have changed.
