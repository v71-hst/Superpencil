# Better design-to-code

> Use when: turning a design in the file into working front-end code — HTML and CSS, React or another component framework, Tailwind — or keeping existing code and a design in step with each other.

## The idea

Code built from a design should be the code a careful developer would have written by hand: semantic elements, real layout (flex and grid, not coordinates), shared tokens, components that match the design's components. The design file already holds that structure — auto layout is flexbox, variables are custom properties, components are components — so the work is translation, not tracing. Read the structure, map it one to one, then compare the running result against the design and close the gaps.

## Rules

1. **Read before writing.** Get the frame's tree, the variables and the component list first. Know which parts are instances of what, which values are tokens, and how each container lays out its children. Code written from a screenshot alone guesses at all three.
2. **Follow the project, not your habits.** Look at the codebase: framework, styling approach (CSS modules, Tailwind, styled components), existing components, naming, file layout. Reuse the project's button before writing a new one. If the project has no conventions yet, ask or choose the simplest (plain HTML and CSS).
3. **Tokens first.** Turn the design's variables into the codebase's token form before any component: CSS custom properties on `:root`, with themed values under a selector or media query. Every colour, space, radius and font size in the code refers to a token. A hex value in a component file is a bug.
4. **Map layout properties directly.**
   - `layout: "horizontal" / "vertical"` → `display: flex` with `flex-direction: row / column`.
   - `gap`, `padding` → the same.
   - `justifyContent`, `alignItems` → the same, with `space_between` → `space-between`.
   - `"fill_container"` → `flex: 1` on the main axis, `align-self: stretch` (or `width: 100%`) on the cross axis.
   - `"fit_content"` → no size set; the content decides.
   - `layout: "none"` with x/y → `position: relative` parent, `position: absolute` children; use sparingly, as the design should.
   - `clip: true` → `overflow: hidden`.
5. **One design component, one code component.** Overrides become props; slots become children; states become `:hover`, `:active`, `:focus-visible`, `:disabled` or a prop for non-pointer states. Do not flatten instances into repeated markup.
6. **Semantics are not in the design; add them.** Headings in order, `button` for actions and `a` for navigation, `label` tied to inputs, lists as lists, landmarks (`header`, `nav`, `main`, `footer`), alt text on meaningful images. Layer names often hint at the role.
7. **Text is real text.** Font family, size, weight, line height (the design's multiplier is CSS `line-height` unitless) and letter spacing from the design. Let text wrap; never fix heights on text containers.
8. **Assets are exported, not redrawn.** Icons from the same icon library the design names (lucide, feather, Material Symbols, phosphor). Custom vectors exported as SVG. Photos exported or linked at sensible sizes with width and height set.
9. **Design fixed sizes are often intentions.** A 1440 frame means "desktop", not `width: 1440px`. The content cap becomes `max-width`; the frame becomes a fluid container. Load `responsive` for the smaller widths.
10. **Verify by comparison.** Run the code, look at it next to the design at the same width, and fix differences in spacing, type and colour until they match. Then test what the design cannot show: long content, keyboard use, narrow widths.

## Tailwind notes

- Put the tokens in the theme (v4: `@theme { --color-accent: ...; --spacing-...; --radius-...; }` in the CSS entry file; v3: `theme.extend` in the config) so utilities like `bg-accent` and `rounded-md` come from the design's names.
- Prefer theme utilities over arbitrary values. `p-[13px]` usually means the design is off its scale or a token is missing; fix that instead.
- Layout mapping: `flex flex-col gap-4 p-6`, `items-center justify-between`, `flex-1` for fill, `w-fit` rarely needed.
- Dark mode: themed variables under `.dark` or `@media (prefers-color-scheme: dark)`, so class names do not change per theme.
- Check the project's Tailwind version before writing config; v3 and v4 configure themes differently.

## In Superpencil

- Inspect with `get_tree` for the outline, `get_nodes` (with a depth) for exact properties of the frame you are building, `get_variables` for tokens and `list_components` for the component inventory.
- `export_node` with format `html` writes a self-contained HTML fragment. It is absolutely positioned with inline styles, built to look identical to the canvas: use it as a visual reference or a quick static mock, not as production markup. Write the real code from the node data.
- `export_node` with format `svg` for custom vector artwork and `png` (scale 2) for raster assets; they are saved next to the design file, from where you copy them into the project.
- Shader fills and shader effects have no CSS equivalent and are left out of the HTML export. Recreate them with a canvas, a CSS gradient or animation, or a still exported as PNG, and tell the user which you chose.
- `script` nodes are generated content: implement the same logic in the app (a chart library, a loop in a template) rather than exporting the generated layers.
- Prototype `link`s tell you the navigation: the target frame is the route or view, the transition is a hint for motion (load `transitions-dev`).
- Compare: `screenshot` the design frame at scale 1, capture the running page at the same width, and view them side by side. If the built page is reachable by URL, a `browser` node placed next to the frame shows it live on the canvas for the user.
- When the design changes after the code exists, change the token or component in both places in the same task, and say what you synced.

## Check before you finish

- [ ] No literal colours, spacing or radii in component code; all refer to tokens that match `get_variables`.
- [ ] Each design component maps to one code component with the same name or an obvious equivalent.
- [ ] No absolute positioning where the design used auto layout.
- [ ] Headings, buttons, links, labels and landmarks are semantic; images have alt text.
- [ ] Side-by-side comparison at the design's width shows no visible difference in spacing, type or colour.
- [ ] The page holds up with longer text and at a narrower width than the design.
- [ ] Hover, focus, pressed and disabled states from the design exist in code.
- [ ] Anything not carried over (shaders, generated content, motion) is listed for the user.

## Common mistakes

- Shipping the absolutely positioned HTML export as the product.
- Pixel widths copied from frames, so the page breaks at any other window size.
- `div` for everything, including buttons and headings.
- A new one-off button written beside the project's existing button component.
- Tailwind classes full of arbitrary values because tokens were never set up.
- Redrawing icons as inline paths when the design names a library icon.
- Declaring it done from the code alone, without ever looking at the running result next to the design.
