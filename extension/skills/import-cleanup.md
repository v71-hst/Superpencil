# Better imports

> Use when: bringing outside work into a file and making it usable — a Figma file, a web page or HTML, an SVG, a screenshot or picture to rebuild — or tidying any messy file full of absolutely placed, unnamed layers.

## The idea

An import gives you a picture of a design, not a design. The layers look right but carry none of the decisions: nothing is a component, nothing uses a token, everything is pinned to coordinates, and names are whatever the source left behind. Work done on top of that inherits the mess. So an import is always two steps: bring it in, then rebuild the parts you will keep into real structure — auto layout, variables, components, names — and delete the rest. The rebuild is usually faster than it sounds, and everything after it is faster because of it.

## Rules

1. **Know why you are importing.** As a reference to design beside, as a starting point to restyle, or as the actual design to continue. A reference can stay raw (and should be labelled as one). The other two must be rebuilt.
2. **Import the least you need.** One page, one frame, one section of a site. Large imports bury the useful parts and slow the file.
3. **Look before touching.** Screenshot the result and compare it with the source. Note what did not come across (fonts, effects, images, scripts) so you fix causes, not symptoms.
4. **Harvest tokens first.** Read the colours, font sizes, radii and spacing the import actually uses. Collapse near-duplicates (seven almost-identical greys become two), name them by role, and create variables. Do this before restructuring so the rebuilt layers use them from the start.
5. **Rebuild outside-in.** Page → sections → rows and columns → components → text. At each level, replace coordinates with a layout direction, a gap and padding. Spacing values snap to the scale; a measured 23 is a 24.
6. **Find the repeats.** Anything that appears three times (nav items, cards, buttons, list rows, inputs) becomes one component with overrides; the copies become instances.
7. **Flatten the wrappers.** Web imports arrive with containers inside containers that do nothing. A frame with one child and no fill, stroke, padding or clipping should go; its child moves up.
8. **Name as you go.** Sections by purpose (`Hero`, `Pricing`), components by kind (`Button/Primary`), inner layers by role (`Label`, `Icon`). Leftover names like `div`, `Frame 4127` or `Group 12` mark places not yet cleaned.
9. **Fix text properly.** Each text node gets the right growth mode (single line hugs, paragraphs wrap at the container's width), a size from the type scale and a font that exists. Text split into several nodes per line by the source is merged.
10. **Delete with confidence.** Hidden layers, zero-size nodes, off-canvas leftovers, duplicated masks, empty groups. Keep the raw import in a separate frame until the rebuild matches it, then remove it.
11. **Respect what is not yours.** Importing someone else's page is for study and for the user's own sites. Do not ship another brand's logos, pictures or copy; replace them.

## What each source needs

- **Figma file**: auto layout survives, so structure is mostly sound. Instances arrive as plain layers: re-create components and swap the copies for instances. Styles arrive as literal values: turn them into variables.
- **Web page or HTML**: everything is at free positions and deeply nested. Expect to rebuild layout fully. Pages rendered by JavaScript may import empty or partly; use the page's saved HTML instead. Check which fonts and images came through.
- **SVG**: clean artwork arrives as paths. Unsupported pieces (text, filters, embedded images) are skipped and reported; redo text as text nodes.
- **Screenshot or picture**: nothing is editable. Use it as a locked reference beside the frame and rebuild from measurements, or trace flat artwork into paths.

## In Superpencil

- `import_figma` takes a .fig file saved from Figma (File > Save local copy) and imports one page per call, placed to the right of existing content; ask it to list the pages first and import only the one you need. Pictures are saved in an images folder beside the design.
- `import_html` takes a URL or markup and a layout width (1280 by default; 390 for a phone view). It returns one frame of layers at free positions and reports what it could not import.
- `insert_svg` converts SVG markup into a frame of editable paths and reports skipped elements.
- `analyze_image` measures a picture's shapes, colours and positions, which beats estimating by eye when rebuilding from a screenshot; `vectorize_image` traces flat artwork; `remove_background` cuts a subject off a plain backdrop.
- Take stock: `get_tree` for the outline, `get_editor_state` for counts, `lint_design` for literal colours, fractional positions, empty and hidden layers and too many fonts, `check_layout` for missing fonts, icons and overflow. The lint output is your to-do list.
- Harvest tokens with `set_variables`, then apply lint's suggested fixes in one `apply_operations` batch.
- Rebuild a section by inserting a new auto-layout frame next to the raw one and using `move` to bring the keepers into it in order, rather than editing coordinates in place. For a simple region, `replace` the raw frame with a cleanly written one.
- Convert repeats: make the best copy `reusable: true`, then `replace` the others with `ref` instances carrying their text and pictures as overrides.
- Verify by comparison: `screenshot` the raw import and the rebuilt frame at the same size and view them together; small spacing differences from snapping to the scale are expected, missing content is not.
- Keep raw imports in their own section (`create_section`, named "Imported") and hide it with `focus_sections`; delete it when the rebuild is accepted.
- Replace standard pictograms that came in as paths with `icon` nodes from the matching library.

## Check before you finish

- [ ] The rebuilt frame matches the raw import in a side-by-side `screenshot`, apart from deliberate snapping.
- [ ] `lint_design` reports no literal colours that duplicate a variable, no fractional positions, no empty or hidden leftovers.
- [ ] `check_layout` reports no missing fonts, icons or components and no overflow.
- [ ] No important layer is placed by x/y inside a frame that could use auto layout.
- [ ] Repeated elements are instances of components (`list_components` shows them with sensible counts).
- [ ] No layer the user will touch is still called `div`, `Frame 123` or `Group 7`.
- [ ] The raw import is removed, or parked in a clearly named, hidden section.
- [ ] Third-party logos, pictures and copy are replaced or flagged to the user.

## Common mistakes

- Designing straight on top of a raw import and fighting coordinates for the rest of the project.
- Importing a whole site or a whole Figma file to get one screen.
- Keeping all forty near-identical colours as forty variables.
- Wrapping the mess in new frames instead of replacing it.
- Leaving every button as its own unlinked group of rectangle and text.
- Trusting the import without comparing it with the source, then inheriting a missing font or a dropped section.
- Treating an imported competitor page as a finished design.
