# Better scripts and shaders

> Use when: a design needs content made by code rather than drawn by hand — a script that generates layers (charts, grids, patterns, repeated items from data) or a GLSL shader used as a fill or an effect (animated backgrounds, glows, distortion, pixelation, VFX-style looks).

## The idea

Scripts and shaders are the two programmable layers of a design. A script answers "there are many of these, and they follow a rule": it returns ordinary nodes, so the result is crisp, themable and exportable. A shader answers "this surface has a look no stack of fills can give": it runs per pixel on the graphics card and can move. Both should behave like well-made components: a small set of named inputs with sensible defaults and ranges, no magic numbers inside, and a result that still fits the design system around it.

## Rules

1. **Reach for the simplest tool that works.** Solid fills, gradients, mesh gradients, texture fills, shadows and blurs come first. Grain, paper, metal, wood, dots, stripes, grids, honeycomb, vignettes and glows are texture fills (`get_guide` topic `textures`): never write a script, a shader or Python for them. A script only when hand-placing would mean dozens of similar layers or the content depends on data. A shader only for looks that need per-pixel maths or motion.
2. **Expose the decisions as inputs.** Count, size, spacing, colours, speed, intensity, seed. Each input has a default that looks right and a range that cannot break it. A user should be able to restyle the result from the properties panel without opening the file.
3. **Inputs take tokens.** Colours and sizes are passed from the design's variables, so the generated content follows themes. Hard-coded hex values inside a script or shader are the same mistake as literals in a layer.
4. **Scripts are pure functions.** Same inputs and size, same output. No reliance on time or outside state. Compute from the given width and height so the result adapts when the node is resized.
5. **Generate tidy nodes.** Named, on whole pixels, as few as will do. Prefer one path with many segments over hundreds of rectangles when the shapes share a style; keep counts in the low hundreds.
6. **Shaders are resolution-independent.** Work in normalised coordinates derived from the resolution uniform; correct for aspect ratio; never assume a size in pixels.
7. **Motion is slow and loops cleanly.** Background movement should be barely noticeable: a full cycle in 6–20 seconds. Drive it from the time uniform through periodic functions so there is no visible jump. Fast, busy motion behind text makes it unreadable.
8. **Respect the content on top.** A shader background needs a calm, even-toned area where text sits, or a scrim between. Check contrast against the brightest and darkest moment of the animation.
9. **Cost matters.** Keep loops short and fixed-length, avoid many texture reads per pixel, and do not put heavy shaders on many nodes at once or on full-page frames in files with hundreds of screens.
10. **Plan the fallback.** Shaders do not export to HTML and may not exist in the target platform. Decide what a still image, a CSS gradient or an engine-side effect will stand in for it, and note that in the file.

## Recipes worth knowing

- Scripts: bar and line charts from an array, a calendar or heat-map grid, a ring of items, avatars or cards repeated from a list, tick marks and rulers, a randomised but stable scatter of decorations.
- Shader fills: soft moving gradient fields, moving noise, aurora or liquid-like flows, a rotating conic sheen.
- Shader effects: pixelate, chromatic offset, glow from the node's distance field, wave distortion of the node's content, frosted backdrop refraction.

## In Superpencil

- **Script node**: `{ "type": "script", "scriptUri": "./scripts/name.js", "width": ..., "height": ..., "inputs": { ... }, "clip": true }`. Write the file with `asset` (path, content); read an existing one with `asset` (path only) before changing it.
- The file starts with a `/** ... */` header: `@schema 2.11` and one `@input` line per input — `number(min=, max=)`, `color`, `string`, `boolean`, `enum("a", "b")`, or `ref` (a component id to instantiate) — each with a default.
- The body reads `pencil.width`, `pencil.height` and `pencil.input.<name>`, and must `return` an array of nodes positioned within the node's box. `Math.random()` is seeded per node, so output is stable between renders. There is no DOM and no network.
- Generated layers are read-only. To change them, `update` the script node's `inputs` or edit the script file; every node using the file re-renders.
- To repeat a component from a script, declare a `ref` input and emit `{ "type": "ref", "ref": pencil.input.item, ... }` nodes with overrides.
- **Shader fill**: `"fill": { "type": "shader", "url": "./shaders/name.glsl", "uniforms": { ... } }`. **Shader effect**: the same object under `effect`, which post-processes the whole node.
- Shaders are WebGL 1.0 fragment shaders. `gl_FragCoord` is in node units with the origin at the top-left and y down. Output premultiplied alpha.
- Annotate uniforms in a `/** */` comment directly above each: `@resolution`, `@time`, `@mouse`, `@sdf` (signed distance to the node's outline), `@content` (the node's own rendering), `@backdrop` (what is behind it), and for user controls `@label`, `@default`, `@range min, max`, `@color`. A plain sampler uniform takes an image path.
- Pass variables as uniform or input values (`"$accent"`) so themes apply.
- After every `asset`, take a `screenshot` of the node and run `lint_design`: compile errors are drawn on the node and reported there. For animated shaders, take two screenshots a moment apart to confirm it moves and stays readable.
- Keep assets in `scripts/` and `shaders/` folders beside the design file, named for what they make (`bars.js`, `aurora.glsl`), and reuse one file across nodes with different inputs.

## Check before you finish

- [ ] A simpler fill, gradient or component could not have done the job.
- [ ] Every tunable value is an input or annotated uniform with a default and a range; none are hard-coded.
- [ ] Colours come from variables and look right in each theme.
- [ ] Resizing the node (try half and double size) keeps the result correct.
- [ ] `lint_design` reports no script or shader errors; `screenshot` matches the intent.
- [ ] Text over a shader stays readable at every point of the animation.
- [ ] Generated node count is modest, and heavy shaders are not on many nodes.
- [ ] The fallback for export or the target platform is written in a `note`.

## Common mistakes

- A shader where a two-stop gradient or a texture fill would have looked the same.
- Shading or a texture made with Python and placed as a picture: it has bands, ends in a hard edge and stretches. Texture fills do not.
- Scripts that ignore the node's width and height and draw at fixed coordinates.
- Hard-coded colours, so the generated part stays light when the file goes dark.
- Animated backgrounds fast or contrasty enough to distract from the content.
- Thousands of generated rectangles for a pattern one path could draw.
- Forgetting that the HTML export drops shaders, then discovering a blank hero.
- Editing generated layers by hand and losing the changes on the next render.
