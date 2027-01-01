// Reference text returned by the get_guide tool (GUIDE without a topic; GUIDE_TOPICS for get_guide topic).
import { SHAPE_GROUPS, SHAPE_PRESETS } from '../src/model/shapePresets';
import { TEXTURES, TEXTURE_KINDS } from '../src/render/texture';
import { CATEGORIES, GRADIENTS, GRADIENT_GROUPS, PACK, PACK_AMOUNT, searchPack, type PackTexture } from '../src/render/texturePack';

export const GUIDE = `# .pen format and editing guide (Superpencil MCP)

## Workflow
1. list_open_files → select_file (takes the edit lock for this chat; opens the file if needed).
2. get_editor_state / get_tree to orient yourself; selection to see what the user picked. When it names a project, its game and
   description say what the design is for: follow them.
3. apply_operations to edit (atomic batch = one undo step for the user).
4. screenshot the frame you changed and lint_design, then fix anything that looks wrong.
5. file (action "save") when done if the user wants it saved; file (action "release") if another chat needs it.
More detail on demand: get_guide with topic shapes, textures, drawing, reference, video, import, sections or roblox.

## Document
{ "version": "2.21", "children": [ ...top-level nodes ], "variables": {...}, "themes": {...} }
Every node has "type" and a unique "id" (no "/"). Omit ids on insert and they are generated.
An id that is taken already gets a new one: the result lists them as renamed { "<yours>": "<new>" }, and later operations of the
same batch that name yours mean the new layer.
Top-level nodes are positioned on the canvas with x/y. Usually each screen is a top-level frame.

## Node types
frame      container. layout: "none" (children use x/y) | "vertical" | "horizontal" (default horizontal).
           gap, padding (n | [v,h] | [t,r,b,l]), justifyContent: start|center|end|space_between|space_around,
           alignItems: start|center|end, clip: true to hide overflow, cornerRadius (n | [tl,tr,br,bl]).
           shape (also on rectangle): the outline when it is not a plain box, e.g. "corners: cut 18" or "corners: round 18\ntop: notch(center,
           84, deep 34, smooth 14)". Cut, squircle, concave and stepped corners, notches, tabs, speech-bubble tails, arrow points,
           slants, waves, holes. It keeps its size at any width and holds children: use it, never a path, for such boxes (topic "shapes").
group      plain container without its own box.
rectangle, ellipse (innerRadius 0..1, startAngle, sweepAngle), polygon (polygonCount), line
path       geometry: SVG path data; viewBox [x,y,w,h] maps it onto width×height.
           (the user can edit its points by hand: double-click the path, or select it and press Enter)
text       content, fontFamily (Google Fonts), fontSize, fontWeight ("400","600","bold"), lineHeight (multiplier),
           letterSpacing (px), textAlign, textAlignVertical, textGrowth:
             "auto" (no wrap; width/height ignored) | "fixed-width" (wraps, height grows) | "fixed-width-height".
icon       library: "lucide" | "feather" | "Material Symbols Outlined|Rounded|Sharp" | "phosphor", icon: name, fill: color.
note / prompt / context   annotation cards with content.
ref        component instance: { type: "ref", ref: "<component id>", descendants: { "<child id path>": { props } } }.

## Sizing
width/height: number | "fill_container" (stretch inside a vertical/horizontal parent) | "fit_content" (hug children).
Optional fallback: "fit_content(200)". Children of layout frames ignore x/y unless layoutPosition: "absolute".

## Paint
fill / stroke: "#RRGGBB" | "#RRGGBBAA" | "$variable" | array of paints (last paints on top) |
  { type: "gradient", gradientType: "linear"|"radial"|"angular", rotation (deg, CCW, 0 = up), colors: [{color, position 0..1}] } |
  { type: "mesh_gradient", columns: 2..4, rows: 2..4, colors: [one per point, row by row], points?: [[x,y] | { position: [x,y],
    leftHandle?, rightHandle?, topHandle?, bottomHandle? (relative offsets) }] } (points default to an even grid in 0..1;
    keep the points on the edges where they are and move inner ones for soft, organic colour fields) |
  { type: "image", url: "./relative.png", mode: "cover"|"contain"|"stretch", transform?: [a,b,c,d,tx,ty] }.
  Image crop: transform is applied to the picture after it is fitted to the box, in units of the box
  ([2,0,0,2,-0.5,-0.5] zooms into the middle 2x; [2,0,0,1,-1,0] shows the right half). Omit it for no crop.
  9-slice (panels and buttons whose corners must not stretch, Roblox ScaleType.Slice): add mode: "stretch",
  slice: [left, top, right, bottom] in pixels of the picture, and sliceScale (default 1) for how big the corners are drawn.
  { type: "texture", kind: "paper", amount?: 0..1, scale?: 1, color?, shade? } lies over the paint under it, so put it after a
  colour: fill: ["#2B3A4A", { "type": "texture", "kind": "brushed" }]. Surfaces, patterns and shading (vignette, glow, sheen,
  bevel) without seams or bands at any size: use these, never a picture made with Python or a script. 700 more in the library
  (halftones, sunbursts, smoke, icons...) and 138 gradient presets: get_guide topic "textures", find: "<words>".
strokeWidth (n or {top,right,bottom,left}), strokeAlignment: inner|center|outer, strokeLinejoin: miter|round|bevel,
  strokeLinecap: butt|round|square. strokeDash: [dash, gap, ...] makes any stroke dashed ([6,4]); dots are
  strokeDash: [0, spacing] with strokeLinecap: "round".
  On text, stroke is an outline of the letters: around them unless strokeAlignment says otherwise, so they keep their
  weight (white text, stroke "#1A1A1A", strokeWidth 3 = a game title). It adds nothing to the text's box: leave room.
effect: { type: "shadow", shadowType: "outer"|"inner", offset: {x,y}, blur, spread, color } | { type: "blur", radius } |
        { type: "background_blur", radius } — or an array of these.
opacity 0..1, rotation (deg CCW), flipX/flipY, enabled: false hides a node.
mask: true (rectangle, ellipse, polygon, path or frame with fixed size, inside a group or a layout:"none" frame) makes
  the layer a mask: it paints nothing and clips every sibling AFTER it in the children list to its outline.
  To mask a photo into a circle: group [ ellipse {mask:true}, rectangle {image fill} ].

## Variables & themes
variables: { "brand": { "type": "color", "value": "#3366FF" } }. Reference anywhere as "$brand".
Themed values: "value": [ { "value": "#FFF" }, { "value": "#111", "theme": { "Mode": "Dark" } } ] with themes: { "Mode": ["Light","Dark"] }.

## Components
Mark any node reusable: true to make it a component. Instantiate with the "instantiate" op.
Nodes inside an instance have ids like "<instanceId>/<childId>"; "update" on such an id stores an override.
Libraries: "imports": { "<alias>": "./other-file.spen" } at the top level makes that file's components usable here.
list_components lists them with ids like "<alias>:<id>"; instantiate them by that id ("component": "kit:button").
Their nested components and variables come with them. A library's components are edited in the library file.
Slots: a frame inside a component with slot: [] (or slot: ["<suggested component id>", ...]) is a place each instance
fills with its own content. Fill it with children replacement: instantiate with
  "overrides": { "<slotId>": { "children": [ { "type": "ref", "ref": "<component id>" }, { "type": "text", ... } ] } }
or later { "op": "update", "id": "<instanceId>/<slotId>", "props": { "children": [...] } } (ids are generated).
Use slots for the parts of a component that differ per use (a card's body, a list's rows, a dialog's actions)
instead of making one component per variation.
States (variants): on the component, states: { "hover": { "root": { props }, "descendants": { "<child id path>": { props } } }, "pressed": {...}, "disabled": {...} }.
An instance shows one with state: "hover". In Present mode "hover" and "pressed" play automatically under the mouse.

## Status (out of date / up to date)
A top-level layer can carry status: "outdated" (an older version that still has to follow the new design) or
"current" (up to date). The user sees a red or green outline with a tag on the canvas; it never exports. Set it with
update ({ "status": "current" }, null clears it); when you bring an outdated screen up to date, set it to "current".

## Prototype links
Any node can have link: { "to": "<top-level frame id>" | "__back", "transition": "instant" | "dissolve" | "slide-left" | "slide-right" | "slide-up" | "slide-down" }.
Clicking it in Present mode navigates. Use this to wire up flows (buttons -> screens, back buttons -> "__back").

## Comments
The user can pin comments on the canvas. Tool results include a note when comments are waiting: read them with comments,
do what they ask, then reply with comments (id, text; optionally resolve: true). Asked to keep an eye on them: comments
with wait_seconds waits for the next one.

## Sections
Files with many top-level frames should be grouped into sections (the sections tool); hidden sections are not
rendered, so big files stay fast. get_guide topic "sections" has the details.

## apply_operations
[
  { "op": "insert", "parent": "<frame id or null for top level>", "index": 0, "node": { "type": "frame", ... , "children": [...] } },
  { "op": "update", "id": "<id>", "props": { "fill": "#FF0000", "width": null } },   // null removes a property
  { "op": "delete", "id": "<id>" },
  { "op": "move", "id": "<id>", "parent": "<new parent>", "index": 2, "x": 10, "y": 20 },
  { "op": "duplicate", "id": "<id>", "props": { "x": 400 } },
  { "op": "replace", "id": "<id>", "node": { ...full node... } },
  { "op": "scale", "id": "<id>", "factor": 1.5 },   // the layer and everything in it: sizes, positions, gaps, padding, radii, strokes, font sizes, shadows
  { "op": "swap", "id": "<instance id>", "component": "<component id>" },   // another component in its place; matching text and changes are kept
  { "op": "instantiate", "component": "<component id>", "parent": "<frame>", "props": { "x": 0 }, "overrides": { "<childId>": { "content": "Buy" } } }
]
If any operation is invalid the whole batch is rejected and nothing changes.

## Vector artwork (insert_svg / ai_pen_draw / vectorize_image)
For logos, icons and illustrations, write SVG markup and call insert_svg (frame of editable path nodes, scaled to
width×height). Keep it clean: a viewBox, flat fills or simple gradients, no text (add text nodes separately).
Turn artwork you reuse into a component (reusable: true on the frame) instead of inserting copies.
AI Pen drawings (ai_pen_draw, watched by the user) go in passes: get_guide topic "drawing". Remaking a reference 1:1:
topic "reference". Videos: topic "video". Imports (Figma, HTML, background removal, tracing): topic "import".
Prefer icon nodes for standard UI icons and frames/shapes/gradients for decoration; use SVG for custom artwork.
A box with an unusual outline (cut corners, notch, tab, tail, ribbon, ticket) is a frame with shape, not SVG: topic "shapes".

## Scripts (generated content)
A script node runs a JavaScript file and draws the nodes it returns inside its box:
{ "type": "script", "scriptUri": "./scripts/bars.js", "width": 400, "height": 300, "inputs": { "count": 8 }, "clip": true }
Write the file with asset (path, content). It must start with a header declaring the schema and inputs:
/**
 * @schema 2.11
 * @input count: number(min=1, max=50) = 12
 * @input color: color = #3B82F6
 * @input label: string = "Sales"
 * @input filled: boolean = true
 * @input style: enum("bars", "dots") = "bars"
 * @input item: ref            // id of a component; emit { type: "ref", ref: pencil.input.item, ... }
 */
The body gets pencil.width, pencil.height and pencil.input.<name>, and must \`return\` an array of .pen nodes
positioned inside 0..width × 0..height. Math.random() is seeded per node, so output is stable. No DOM/network access.
Generated nodes are read-only: change inputs (apply_operations update on the script node) or the script file.

## Shaders (WebGL 1.0 fragment shaders)
Shader fill:   "fill": { "type": "shader", "url": "./shaders/silk.glsl", "uniforms": { "u_speed": 0.5 } }
Shader effect: "effect": { "type": "shader", "url": "./shaders/pixelate.glsl", "uniforms": { ... } }  (post-processes the node)
gl_FragCoord is in node coordinates (origin top-left, y down, node units). textureSize(sampler, 0) is available.
Uniform annotations go in a /** */ comment right above each uniform:
  @resolution (vec2 node size) · @time (float seconds, animates) · @mouse (vec2 pointer position)
  @sdf (sampler2D: r = signed distance, positive inside; gb = gradient direction) · @content (sampler2D: the node's
  own rendering below the shader; for effects the whole node) · @backdrop (sampler2D: what is behind the node)
  @mipmap · @color (color picker for vec3/vec4) · @default <value> · @range <min>, <max> · @label <name>
sampler2D uniforms without a special tag take an image path (relative to the .pen file) as their value.
Example:
/** @resolution */ uniform vec2 u_resolution;
/** @content */ uniform sampler2D u_content;
/**
 * @label Pixel Size
 * @default 8
 * @range 1, 64
 */
uniform float u_pixelSize;
void main() {
  vec2 cell = (floor(gl_FragCoord.xy / u_pixelSize) + 0.5) * u_pixelSize;
  gl_FragColor = texture2D(u_content, cell / u_resolution);
}
Output is premultiplied alpha (like gl_FragColor in pen.dev). Screenshot after writing a shader: compile errors are shown on the node
and reported by lint_design.

## Design quality
The format is only half of it. design_skills lists the built-in design skills (un-ai, interface, layout,
typography, colors, ui, writing, transitions, accessibility, polish, interface-review and more); design_skills with
names loads them. Load the ones that fit before designing or reviewing, and run their checklists (lint_design,
screenshot at full size and as a thumbnail) before you call anything finished.

## Tips
- Prefer layout frames (vertical/horizontal + gap/padding) and fill_container over absolute x/y for UI.
- Reuse existing variables and components (variables, list_components) to match the design system.
- Keep names meaningful: the user sees them in the layers panel.
- Always screenshot after visual changes.
`;

// The detail the tool descriptions leave out, read only when needed (get_guide topic).
/** What a category of the library is for. */
const ABOUT = {
  Patterns: 'stripes, checks, grids, icons, scales, camouflage, sci-fi panels',
  Halftones: 'dots and other shapes that fade, for comic and arcade looks',
  Gradients: 'masks in one colour: fades, glows, rims, frames, gloss, light rays',
  'Color Meshes': 'soft backgrounds with their own colours',
  'Special FX': 'sunbursts, speed lines, splats, smoke, fire, lightning, magic circles, HUD rings, damage edges, dust',
};

const placed = (t: PackTexture) => (t.tile === 'xy' ? (t.fit === 'tile' ? `tile of ${t.size}` : 'fills the layer, repeats') : t.tile ? `repeats ${t.tile === 'x' ? 'across' : 'down'}` : t.fit);
/** get_guide topic "textures" with `find`: library textures and gradient presets by words. */
export function findTextures(find: string): string {
  const most = 40, found = searchPack(find), words = find.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const own = TEXTURE_KINDS.filter(k => words.some(w => `${k} ${TEXTURES[k].label} ${TEXTURES[k].about}`.toLowerCase().includes(w)));
  const gradients = GRADIENTS.filter(g => words.length && words.every(w => `${g.name} ${g.group} gradient`.toLowerCase().includes(w)));
  const parts: string[] = [];
  if (own.length) parts.push(`Made here (sharp at every size, no file): ${own.join(', ')}`);
  if (found.length) parts.push(`Library, as { "type": "texture", "kind": "<name>" }${found.length > most ? ` (the first ${most} of ${found.length}: add a word)` : ''}\n${found.slice(0, most).map(t => `  ${t.key}: ${t.category}, ${placed(t)}; ${t.tags}`).join('\n')}`);
  if (gradients.length) parts.push(`Gradients, as they go into fill\n${gradients.slice(0, 15).map(g => `  ${g.name} (${g.group}): ${JSON.stringify({ type: 'gradient', gradientType: 'linear', rotation: g.rotation, size: { height: 1 }, colors: g.colors })}`).join('\n')}`);
  return parts.join('\n') || `Nothing matches "${find}". Try one plain word: stripes, dots, sunburst, smoke, sword, frame, gold.`;
}

export const GUIDE_TOPICS: Record<string, string> = {
  shapes: `# Shapes (the shape property; SVG Playground in the editor)
A frame or rectangle can have shape: a few words that say what its outline is. The box gives the size, the words give corners and
edges in pixels, so nothing stretches: change width or height, or use fill_container, and the notch stays as it is. The frame still
holds children, lays them out, clips to the shape (clip: true), and its fill, stroke, shadow and mask follow it. Set it like any
property: { "op": "update", "id": "...", "props": { "shape": "corners: cut 18, sharp" } }. null makes it a plain box again.
The user can change the same thing by hand: handles on the canvas, the Shape section, or SVG Playground.

One thing per line (or separated by ;):
corners: <style> <size>            all four. Styles: round, squircle, concave, cut, step, sharp, pill (full round, no size)
corners: cut 18, sharp             top left and bottom right, then the other two. Four entries: clockwise from the top left
corners: cut 40x16                 different along the side and down it
top-right: concave 30              one corner on its own (top-left, top-right, bottom-right, bottom-left)
<edge>: <feature>(<place>, <width>, <options>)     edge: top, right, bottom, left, sides (left and right) or all
skew: 34                           pushes the top to the right (below 0: left), inside the box
hole: circle(x, y, size) | slot(x, y, width, height, round 6) | dots(x, size, gap 8)      a dotted tear line runs top to bottom
No corners line: the layer's cornerRadius counts.
Places: start, center, end, 40 (pixels from the left or top), end-40, 30%.

notch(center, 84, deep 34, smooth 14)      soft dip, for a round button in a bar
bump(center, 84, high 26, smooth 16)       the same, outwards
bite(center, 28)                           half a circle cut out
tab(start, 108, high 34, round 10, foot 12)     stands on the edge; at start or end it is flush with the side. in: cut into the box
tail(26%, 26, deep 18, lean -12)           pointer of a bubble; lean moves its tip; round 3 softens it
Whole edge, one per edge: point(26) or point(20, in), slant(34), wave(60, deep 16), zigzag(20, deep 9), scallop(12, gap 8)
Any feature takes in or out.

What sticks out (tabs, tails, bumps, points) lies OUTSIDE the box: children and padding are not affected, so leave room for it
beside the box. In Roblox a shaped box becomes one picture behind its contents; with corners only it is a small 9-slice that
serves every size. A few shaped things per screen say more than one on every box.
Mistakes in a recipe are reported by apply_operations and lint_design; the rest of the recipe still counts.

## The library (copy a line, change the numbers; width × height is only what it was drawn at)
${SHAPE_GROUPS.map(g => `${g.name}\n${SHAPE_PRESETS.filter(p => p.group === g.id).map(p => `  ${p.name} (${p.w}×${p.h}): ${p.shape.replace(/\n/g, '; ')}`).join('\n')}`).join('\n')}`,

  roblox: `# A design in Roblox Studio (export_roblox)
Do not measure a design from get_tree or screenshots: export_roblox works out every object and value exactly.
Building it yourself (the usual way): action "sheet" lists every object with its properties, in Studio's own words.
Build from that, then action "check" gives Luau to run in Studio (into: the path of what you built) that lists every
layer in another place, every other colour, font or size, and what is missing. Fix, run it again, until nothing is left.
Name the objects as in the sheet, so they are found.
When the user asks for the export: action "build" gives Luau that makes it all. Run it with execute_luau (Edit). It
answers with a report: what it made or changed, what is missing, and a measurement of the result, so a screenshot is only
for a last look. After changing the design, build again: only the differences are applied, scripts and objects the user
added stay, and what they changed in Studio (a property, a name, where an object is) is kept and reported unless the design
changed it too. dry_run first when they have worked on it in Studio. A layer they deleted there comes back: to leave it
out for good, set roblox: { as: "skip" } on it. An object with the attribute SuperpencilKeep = true is never touched, nor what is in it.
One layer of a UI that was built whole is not built on its own: build the whole frame again (check does work on one layer).
Long scripts: save_path "<a folder that Studio's Script Sync mirrors>/Name.luau" makes a ModuleScript there, and only a
one-line call has to be run.
Pictures (icons, drawings, blurred or masked layers, photos): action "pictures" saves them and gives addresses that
Studio's upload_image can read. Uploading publishes to the user's account: ask first. Pass the ids back as uploaded; they
stay with the design, and a picture whose art changes is listed again.
Per layer, with apply_operations (update, a property of the layer):
  roblox: { as: "frame"|"button"|"scroll"|"textbox"|"group"|"picture"|"skip", name: "NameInStudio",
            anchor: "top-left"|"top"|...|"center"|"bottom-right", image: "rbxassetid://123" } (all optional)
  Automatic: a layer with a prototype link or a name such as "Buy button" is a TextButton; a clipped list with more in it
  than fits is a ScrollingFrame; a layer sticks to the edge it is nearest to. "picture" flattens a layer with all in it.
On the exported frame: roblox: { export: { resize, lists, into, pictures } } keeps the settings. A frame with the shape of a
  screen fills the screen (the round corners and outline of a drawn phone are left out); an anchor on it makes it a panel
  pinned there.
Facts it takes care of, and you must when writing Luau by hand:
- TextSize is the height of a line, not the font size: Inter 16 is TextSize 19, Montserrat 16 is 20, Oswald 16 is 24. It is
  a whole number, 100 at most (larger text: a UIScale in the label).
- Roblox turns a layer clockwise about its middle, a design counter-clockwise about its top-left corner.
- UIShadow, one UICorner radius per corner, UIStroke.BorderStrokePosition and radial UIGradients exist: no images for those.
- UICorner does not cut off children (a CanvasGroup does) and does not work on a ScrollingFrame.`,

  textures: `# Textures (a fill with type: "texture")
Grain, materials, patterns and soft shading that Superpencil makes itself. The design keeps the recipe, so nothing has to be
generated, saved or placed: no Python, no script node, no image. The same pixels come out on the canvas and in PNG, SVG, HTML
and Roblox. Tiles have no seams at any size, shading has no bands and no visible edge.
{ "type": "texture", "kind": "<one below>", "amount": 0..1 how strong, "scale": 1 = normal size (0.1 to 8),
  "color": the light side (default white), "shade": the dark side (default black), "seed": another one of the same kind,
  "weight": 0..1 how thick (patterns), "angle": degrees, "center": { "x": 0.5, "y": 0.5 } (glow, sheen), "opacity", "blendMode" }
It is laid over the paints before it in the list: ["#3A2A1C", { "type": "texture", "kind": "wood" }]. Several may be stacked: a
material first, shading last. Leave out what you do not need: every kind has a strength that suits it. color and shade take
variables. Works on frames, shapes, paths, text and strokes.
${(['Surface', 'Pattern', 'Shading'] as const).map(g => `${g}\n${TEXTURE_KINDS.filter(k => TEXTURES[k].group === g).map(k => `  ${k} (amount ${TEXTURES[k].amount}): ${TEXTURES[k].about}. ${['amount', ...TEXTURES[k].uses.filter(u => u !== 'shade'), ...(k === 'vignette' ? ['shade'] : TEXTURES[k].uses.includes('shade') ? ['color', 'shade'] : ['color'])].slice(1).join(', ')}`).join('\n')}`).join('\n')}
Library: ${PACK.size} more as pictures, for when none of the above is it. Never guess a name: get_guide topic "textures", find:
"stripes", "sunburst", "lightning edge"... lists what there is, with the kind to write. In the app from 3.3.0 on
(older versions and VS Code leave them out).
${CATEGORIES.map(c => `  ${c} (${[...PACK.values()].filter(t => t.category === c).length}, amount ${PACK_AMOUNT[c]}): ${ABOUT[c]}`).join('\n')}
  Same fields: amount, scale, color (not for Color Meshes), opacity, blendMode; angle turns it in steps of 90, clockwise.
  One that repeats both ways is a tile of a fixed size; fit: "tile" | "cover" | "stretch" makes one as large as the layer.
  One that repeats one way is as high (or wide) as the layer and sits on the side it fades from: angle 180 for the other side.
  One that does not repeat: fit "cover" (fills it, parts may be cut off), "contain" (all of it, in the middle), "stretch"
  (follows the layer's shape: edges, corners, frames), with scale and center. Each has the one that suits it already.
Gradient presets (${GRADIENTS.length}: ${GRADIENT_GROUPS.join(', ')}): find a name, such as "legendary" or "gold", to get the gradient fill itself.
Recipes
  Panel with depth:  ["#1E2530", { kind: "grain" }, { kind: "bevel", amount: 0.2 }]
  Dimmed background: [ image, { kind: "vignette", amount: 0.6 }]   Light behind a character: { kind: "glow", color: "#6FB7FF" }
  Parchment:         ["#D9C29A", { kind: "paper", amount: 0.3 }, { kind: "vignette", shade: "#5A3A12", amount: 0.4 }]
  Hazard stripes:    ["#F2B705", { kind: "lines", angle: 45, scale: 2, amount: 1, color: "#1A1A1A" }]
  Shop header:       [ gold gradient, { kind: "Sunburst20", amount: 0.25 }, { kind: "DotFade", amount: 0.3 } ]
  Scanlines:         { kind: "lines", scale: 0.25, amount: 0.08 }
  (each { kind } above is short for { "type": "texture", "kind": ... })
Keep it quiet behind text: amount up to about 0.2 there, and stronger only on empty areas. One material per screen, not five.
Pictures that are in the design already: lint_design looks at their pixels and names bands, glows cut off by their box, light rims
and pictures drawn much larger than they are. Replace such shading with a texture or a gradient.
In Roblox a surface or pattern becomes one small tile (ScaleType Tile) and shading one stretched picture; the colour stays a
property, and textures of one colour are uploaded white and tinted.`,

  drawing: `# Drawing with AI Pen (ai_pen_draw)
The user watches each ai_pen_draw call trace onto the canvas stroke by stroke under an "AI Pen" cursor.
Target: request_id for a request from ai_pen_requests (its box is used), frame_id to keep drawing in the frame the first
call returned, or x/y/width/height (+ parent) for a new drawing; prompt says what it is when there is no request.
svg: SVG elements (<path>, <circle>, <rect>, <g>...) in the frame's own coordinates, 0..width by 0..height (a full
<svg> with its own viewBox also works). No <text> or <image>.
Draw like a designer, not in one go:
1. Decide a spec first: stroke width, line caps, palette, corner radius; match artwork already in the file.
2. One call per pass: big blocking shapes and silhouette, then secondary forms, then details and highlights.
3. After each pass, screenshot the frame_id and compare with the request; fix proportions in the next pass
   (clear: true redraws the frame, or edit single paths with apply_operations).
4. Prefer few, smooth cubic Bézier paths, and give shapes ids.
5. Close-up check: check_drawing on the frame, and fix every joint it reports (a stroke end meeting a line must end
   exactly on that line's centre, or its round cap shows as a bump when zoomed in). Then the last pass with done: true.
For white or light artwork, screenshot with background: "dark"; for icons add sizes: [256, 64, 32, 16].
Requests may list reference_ids (image layers under the box), and the user may attach a reference in chat: see topic
"reference". match_aspect: true on the first pass keeps the box width and takes the height from the svg viewBox, so
art drawn in a reference's pixel coordinates fills the frame exactly.
To keep drawing requests as the user makes them: ai_pen_requests with wait_seconds, draw each, wait again.`,

  reference: `# Remaking a reference 1:1 (analyze_image, compare_to_reference)
Never estimate by eye. analyze_image measures the image: size, background and palette, every separate shape (bounding
box, area, fill ratio, mean colour, centre, a hint like bar/disc/triangle/outline).
- Source: path (an image file, e.g. one the user attached; absolute or relative to the design) or id (a layer: an image
  layer, or any frame rendered at scale).
- region: only list shapes inside an area. threshold (default 40): colour distance from the background that counts
  as a shape. max_shapes, min_area limit the list.
- probes: colour runs along rows (probes.rows), columns (probes.cols) and circles (probes.rings: arcs around a centre);
  probes.threshold lower (e.g. 8) shows faint background bands.
- zoom: a pixel-exact enlarged crop with a ruler in image pixels, for small details like lettering or icon parts.
Then build the SVG from the numbers (a viewBox the size of the image keeps coordinates identical), draw it with
ai_pen_draw (match_aspect: true) or insert_svg, and run compare_to_reference (path or reference_id; tolerance, default
48, is the per-channel difference still counted as a match). It renders the drawing at the reference's pixel size and
returns the score, the worst areas in reference and frame coordinates, and reference | render | difference, plus
close-ups. Fix the areas it lists and compare again.
Small parts get lost in a score and in a full-size screenshot: screenshot every icon and small mark you drew on its own, enlarged
(id of that layer, max_size 512), next to a zoom of the same spot in the reference, and fix it until it is the same thing. A
standard icon (gear, arrow, controller) is an icon node or taken from a library, not typed from memory.
Panels, bars and buttons with cut corners, notches or slants are frames with a shape (topic "shapes"), not paths. Do not write your own measuring scripts: these tools are the
workflow.`,

  video: `# Reading a video (read_video)
You cannot watch a video, so read_video turns one into pictures: frames taken at even steps, each labelled with its
number and time.
- Start with the default: 12 frames over the whole clip as one contact sheet.
- Then look closer: start and end (seconds) around the part that matters (the frames are spread over just that part),
  count up to 60 (on several sheets), or times: [...] with layout: "frames" for larger stills of single moments (up to
  20; max_size sets their size, default 1024). columns sets frames across a sheet.
- For motion or timing (an animation, a transition, a bug that flashes by) use every with a small step, e.g.
  start: 3, end: 4, every: 0.05.
Reads what the editor can play: H.264 MP4 and WebM. Sound is not read. Needs one design open in Superpencil (its editor
decodes the video); no file has to be selected. Say which frame numbers or times you are describing.`,

  import: `# Bringing things in
import_figma: path is a .fig file on this computer (in Figma: File > Save local copy). One page per call, as editable
layers placed to the right of the existing content: frames with auto layout, text, vectors as paths, pictures (saved
in images/ next to the design), shadows, masks and image crops; component instances come in as plain layers. page is
a page name or index (default: the first page with layers); list_pages: true only lists the pages. Fonts keep Figma's
names (lint_design reports missing ones).
import_html: html (markup with its <style>) or url (the page and its stylesheets are fetched; scripts are never run,
so pages built by JavaScript import empty or partly). Laid out at width (default 1280, 390 for a phone); boxes become
frames with fills, borders, radii and shadows, text becomes text layers, <img> picture fills, inline <svg> paths. The
result is ONE new top-level frame to the right of the existing content, layers at free positions (layout "none").
remove_background: removes what can be reached from the picture's border without crossing a clear change of colour,
so it works on plain or gently graded backgrounds (icons, product shots, renders, generated art), not busy photos. The
result is a new PNG next to the design (the original stays) and the fill points at it. tolerance 0-100 (default:
chosen from the picture); keep_enclosed: true leaves enclosed background areas (the hole of a ring).
vectorize_image traces a picture into paths (good for flat logos, poor for photos).
After an import, keep what you need and rebuild it with auto layout, variables and components rather than leaving
hundreds of absolutely placed layers. Screenshot the result first.`,

  sections: `# Sections (the sections tool)
Sections are named groups of top-level frames, one per feature or area (e.g. "HUD", "Menus"). Organise files with many
top-level frames into them.
- action "create" (name, frame_ids, hidden): groups frames without moving them; a frame belongs to one section at a
  time. Frame ids come from get_editor_state or action "list". Leave hidden false unless the user asked to hide it.
- action "focus" (ids): shows only these sections and hides every other one. Do this before working on one area of a
  large file: hidden frames are not rendered, so the editor and screenshots stay fast. Tell the user which sections
  you hid (they can show them again in the Sections tab).
- action "update" (id; name, add_frame_ids, remove_frame_ids, hidden). When you add top-level frames to a file that has
  sections, add them to the right section.
- action "delete" (id): the frames stay in the file and become visible again.
Hidden frames can still be read, edited, screenshotted and exported. The user can switch the canvas to the Sections
viewer, which shows one section at a time; tool notes say which section they are looking at.`,
};
