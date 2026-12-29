# Better vector art

> Use when: drawing something custom — a logo or mark, an icon or icon set, a spot illustration, a badge or emblem, a game item or currency icon — or remaking a reference image as clean vectors with AI Pen.

## The idea

Vector art that looks professional is built from a few confident shapes on a shared structure: one grid, one stroke weight, one corner radius, one way of ending a line. Amateur vector work is recognisable by the opposite: wobbly curves with too many points, strokes of five different weights, details that vanish when the drawing is small. So the method is the same every time: decide the system, block in the big shapes, refine, then test at the size it will really be seen.

## Rules

1. **Decide the system before the first path.** Canvas size and grid, stroke weight (or filled, not both at random), corner radius, line caps and joins, palette, and how much detail the smallest size can carry. Write it down; every shape obeys it.
2. **Silhouette first.** The outline alone should say what the thing is. Fill the drawing black and look: if it is a blob, more interior detail will not rescue it.
3. **Build from primitives.** Circles, rounded rectangles, straight lines and arcs, combined. Curves drawn freehand with many points wobble; a curve made from an arc or two well-placed handles does not.
4. **Fewest points that hold the shape.** Points at the extremes of curves (topmost, leftmost), handles horizontal or vertical where possible. Extra points are where lumps come from.
5. **Consistent weight and spacing.** One stroke width across a set. Gaps between strokes no smaller than the stroke itself. Equal visual weight between icons: a circle is drawn slightly larger than a square to look the same size.
6. **Snap to the pixel grid at small sizes.** For icons, straight edges sit on whole pixels and strokes of odd width sit on half-pixels so they render sharp. Design a 24 icon on a 24 grid, not a 512 drawing scaled down.
7. **Joints are exact.** A line that meets another ends on its centre line. Overshoots and near-misses show as bumps and nicks when zoomed, and as mush when small.
8. **Limit the palette.** A mark works in one colour first. Illustrations use three to five colours from the design's tokens, with light and shadow as flat shapes rather than soft gradients, unless the style calls for it.
9. **Sets are designed together.** Line icons share weight, radius, caps and the amount of detail; lay them in a row and fix the one that looks heavier or busier.
10. **Test where it lives.** At final size, on the real background, light and dark, beside real text. A logo must survive at 16 px and in a single colour.

## Sizes to start from

- UI icons: 24 × 24 grid, 2 px of padding (live area 20), stroke 1.5–2, round caps and joins, radius 2 on corners. Small variant on a 16 grid with stroke 1.5.
- App or game icon: 1024 × 1024 master; keep the subject within the central 80%; test at 64 and 32.
- Logo mark: draw on a 64 or 128 square grid; minimum clear space around it equal to a quarter of its height.
- Game item icons: 256 × 256, a bold 6–10 px outline or none at all, a readable shape at 48.
- Spot illustrations: 400 × 300 or 480 × 480, three to five flat colours.

## In Superpencil

- **Library icons first.** A standard pictogram is an `icon` node (`library`: lucide, feather, Material Symbols, phosphor). Draw only what a library does not have, and match the library's weight when you do.
- **One-shot artwork**: write clean SVG and call `insert_svg`. Give it a `viewBox`, flat fills or simple gradients, no text (add text nodes after). It arrives as a frame of editable `path` nodes at the width and height you ask for.
- **UI shapes are not artwork.** A bar with a notch, a cut-corner panel, a ticket, a ribbon or a speech bubble is a frame with a `shape` (`get_guide` topic `shapes`, 38 to start from): it keeps its corners at any size and holds content. Paths are for pictures.
- **Watched drawing**: `ai_pen_draw` in passes — first the spec (stroke, palette, radius), then the big shapes, then details — with a `screenshot` after each pass and corrections before the next. Finish with the final pass marked done. Requests the user drew on the canvas are listed by `ai_pen_requests`; `ai_pen_requests` with wait_seconds keeps you listening for more.
- **Check joints**: `check_drawing` inspects the artwork close up and reports strokes that stop short of or overshoot the line they meet. Fix every one before finishing.
- **Remaking a reference**: do not estimate by eye. `analyze_image` returns the reference's shapes, colours and positions (probe rows, columns and arcs; zoom for small parts). Draw in the image's own pixel coordinates, then `compare_to_reference` and correct the areas it flags, repeating until they match.
- **From a picture**: `vectorize_image` traces an image fill into paths (good for flat logos and silhouettes, poor for photos); `remove_background` first if the subject sits on a plain backdrop. Clean the traced paths afterwards.
- **Screenshots that tell the truth**: light or white artwork needs `background: "dark"`; icons need `sizes: [256, 64, 32, 16]` to see whether they still read small.
- Colours come from variables (`"$accent"`, `"$text"`) so the artwork follows themes. A `path` takes `fill`, `stroke`, `strokeWidth` and a `viewBox` that maps its geometry onto its box.
- Reused artwork becomes a component (`reusable: true` on its frame) and is instantiated, not pasted. An icon set lives in one section, each icon in an identical frame.
- Circular or shaped crops use a mask: a group whose first child is an ellipse or path with `mask: true`.
- Deliver with `export_node` as SVG (and PNG at the sizes the platform needs).

## Check before you finish

- [ ] The system (grid, stroke, radius, caps, palette) is stated and every shape follows it.
- [ ] `screenshot` with `sizes` down to the smallest real size: still recognisable, no filled-in gaps.
- [ ] `screenshot` on both a light and a dark background.
- [ ] Every small icon looked at on its own, enlarged (`screenshot` of that layer, `max_size` 512), not only inside the full screen.
- [ ] `check_drawing` reports no open joints or overshoots.
- [ ] The silhouette alone identifies the subject.
- [ ] Curves are smooth: no visible lumps, no stray points (inspect paths with `get_nodes`).
- [ ] For a reference remake: `compare_to_reference` shows no flagged areas you have not addressed.
- [ ] Reused artwork is a component; colours are variables.

## Common mistakes

- Building a logo or character from dozens of overlapping rectangles and ellipses placed by guesswork.
- Mixed stroke weights and corner radii within one icon or across a set.
- Detail that looks fine at 512 and turns to noise at 24.
- Tracing a photo and shipping the lumpy result.
- Gradients, glows and shadows used to hide a weak shape.
- Text baked into the artwork as paths when a text node would do.
- Checking white artwork on a white screenshot and seeing nothing wrong.
