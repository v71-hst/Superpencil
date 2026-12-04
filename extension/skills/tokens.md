# Better design tokens

> Use when: setting up or cleaning up a file's variables and themes — colours, spacing, radii, type sizes — adding dark mode or a second brand, or preparing a design so its values can be handed to code.

## The idea

A token is a named decision. `#2B6FFF` is a value; "the colour of things you can click" is a decision, and the name is what lets you change your mind in one place. A good token set is small, layered and named by purpose, so a designer picking a colour for a border reaches for "border" and gets the right answer in every theme without knowing the hex. Tokens are also the cleanest bridge to code: the same names become CSS variables, a Tailwind theme, or a Luau table.

## Rules

1. **Two layers, strictly.**
   - *Base* tokens are the raw palette and scales: `blue-500`, `gray-100`, `space-4`. They say what a value is.
   - *Role* tokens say what a value is for: `surface`, `surface-raised`, `text`, `text-muted`, `border`, `accent`, `accent-text`, `danger`. Designs use role tokens only.
2. **Name by purpose, not appearance.** `text-muted`, not `light-gray-text`; `accent`, not `blue`. A name that describes the look breaks the day the look changes or a dark theme arrives.
3. **Start with the smallest set that covers the screen.** Roughly: 3 surfaces, 3 text levels, 2 borders, 1 accent with its hover and its on-colour, 3–4 status colours. Add a token when a real need appears twice.
4. **Themes change values, never names.** Light and dark (or brand A and brand B) are the same role tokens with different values. If a design needs a different token per theme, the roles are wrong.
5. **Dark is designed, not inverted.** Surfaces get lighter as they rise instead of gaining shadows; text is off-white, not pure white; the accent is usually a step lighter and less saturated; borders do more of the separating.
6. **Scales are short and stepped.** Spacing 4, 8, 12, 16, 24, 32, 48, 64. Radius 4, 8, 12, full. Type sizes in six to eight steps. If two neighbours are hard to tell apart on screen, remove one.
7. **Pair what belongs together.** Every fill meant to carry text has a matching on-colour (`accent` and `accent-text`), and the pair meets contrast (4.5:1 for body text) in every theme.
8. **States derive from roles.** `accent-hover`, `accent-pressed`, `surface-hover` are tokens too, so components do not invent their own tints.
9. **No orphans, no literals.** Every token is used; every colour, radius and spacing in the design comes from a token. A literal value is either a missing token or a mistake.
10. **Document by showing.** A small tokens area in the file: swatches with names, the spacing and radius scales drawn to size, the type scale set in real text, shown in each theme.

## Sizes to start from

- Neutral ramp of 9–11 steps from near-white to near-black, tinted slightly towards the accent's hue.
- Accent ramp of 5–9 steps; the 500–600 step is usually the solid accent in light themes, 400 in dark.
- Role mapping for a light theme: `surface` = neutral 0 (white or near), `surface-sunken` = neutral 50, `border` = neutral 200, `text-muted` = neutral 600, `text` = neutral 900.
- Type scale for apps: 12, 13, 14, 16, 20, 24, 32. For marketing: 14, 16, 18, 24, 32, 48, 64.

## In Superpencil

- Read first: `get_variables` returns the file's variables and themes. Extend what exists; do not start a parallel set.
- Write with `set_variables`. A variable is `{ "type": "color" | "number" | "string" | "boolean", "value": ... }` and is used anywhere as `"$name"`.
- A themed value is a list: `"value": [ { "value": "#FFFFFF" }, { "value": "#111418", "theme": { "Mode": "Dark" } } ]`, with the axes declared in `themes: { "Mode": ["Light", "Dark"] }`. The first entry is the default.
- More than one axis is allowed (`"Mode"` and `"Brand"`, or `"Device"`). Each role token lists only the combinations where it differs.
- Preview a theme by setting `theme: { "Mode": "Dark" }` on a frame: everything inside, instances included, resolves in that theme. Put a Light and a Dark copy of a key screen side by side.
- Numbers work the same way: `gap: "$space-4"`, `cornerRadius: "$radius-md"`, `fontSize: "$text-lg"`, `padding` entries. A `Device` axis can change spacing and type sizes between phone and desktop.
- Find literals to convert with `lint_design`: it reports literal colours that duplicate a variable, with the fix. Apply the replacements in one `apply_operations` batch.
- A shared library file (`imports`) carries its variables with its components, so a kit file is also the token source.
- For code: `get_variables` output maps one to one to CSS custom properties; load `to-code` for the mapping and `roblox-ui` for a Luau theme table.

## Check before you finish

- [ ] `get_variables`: every design-facing token is named by role; base tokens are not used directly on layers.
- [ ] `lint_design` reports no literal colours that duplicate a variable.
- [ ] One key screen `screenshot` in each theme: nothing is invisible, nothing is still a light-theme colour in dark.
- [ ] Text-on-fill pairs meet contrast in every theme (load `accessibility`).
- [ ] No two tokens have the same value and the same job.
- [ ] Spacing and radius used in the file are all on the scales.
- [ ] The tokens area in the file shows every role token with its name.

## Common mistakes

- Tokens named after their value (`gray-200-border`, `blue-button`) that become lies after the first restyle.
- Using base palette tokens directly on layers, so a dark theme needs every layer touched.
- Forty greys, because each new screen added "just one more".
- A dark theme made by swapping white and black, with glaring text and vanished borders.
- Hover and pressed colours invented per component.
- Variables defined and never used, next to hundreds of literal values.
- Different names for the same token in design and code.
