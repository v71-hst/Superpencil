# Better Roblox UI

> Use when: designing interface for a Roblox experience — a HUD, a shop, an inventory, a main menu, a settings or daily-reward panel, notifications — or preparing a design so it can be rebuilt as ScreenGui objects in Studio.

## The idea

Roblox UI runs on everything from a small phone held sideways to a 4K monitor to a console across the room, drawn by an engine with its own layout objects and limits. A design that works is therefore built the way the engine thinks: anchored to edges and corners, sized by scale with constraints, made from frames, text, images and a handful of modifiers (corner, stroke, gradient, padding, list and grid layouts). Design with those pieces from the start and the build in Studio is a translation; design freely and it becomes a repaint.

## Rules

1. **Design on a 1920 × 1080 reference and verify small.** That is the common desktop size; then check the same layout at a phone size in landscape (roughly 812 × 375 in Roblox's own units). Most players are on phones: if it does not work there, it does not work.
2. **Anchor everything to an edge, a corner or the centre.** Each HUD cluster belongs to one anchor (health top-left, currency top-right, hotbar bottom-centre). When the screen changes shape, clusters keep their corner and the middle stays clear for play.
3. **Keep out of reserved areas.** The top bar (about 58 px high at the top-left, with the Roblox menu and chat), the player list at top-right on desktop, the thumbstick at bottom-left and the jump button at bottom-right on touch devices, and the notch or rounded-corner insets on phones.
4. **Size by scale, limit by constraint.** Panels and clusters use fractions of the screen with an aspect-ratio constraint so they keep their shape, and a size constraint (or a UIScale driven by screen height) so they neither become tiny on phones nor huge on 4K.
5. **Touch targets at least 44 px on the smallest phone.** Buttons the player hits during action are larger still, well apart, and never under the thumbs' resting positions.
6. **Text must survive scaling.** Short labels, strong contrast, and a stroke or dark plate behind text that sits over the 3D world. Decide for each text whether it scales with its box (with a maximum size) or keeps a fixed size. Numbers that change (coins, timers) get a fixed-width area so the layout does not jitter.
7. **Style from engine parts.** Rounded corners (UICorner, also one radius per corner), outlines inside, on or outside the edge of a box or around letters (UIStroke; a `stroke` on a text layer), linear and radial gradients (UIGradient, up to 20 stops), drop and inner shadows (UIShadow), solid colours and transparency are free. Blurs, masks, icons, drawings and angular or mesh gradients are images you must upload, and scalable panels with decorated borders need 9-slice images (an image fill with mode: "stretch" and slice: [left, top, right, bottom], see get_guide). Budget for them deliberately.
8. **One panel pattern for every menu.** Title bar with close button at the same corner, body, footer actions. Shop, inventory, settings and rewards all reuse it; the player learns it once. Open panels centre on screen and take 60–80% of the height on desktop, nearly all of it on phones.
9. **Show state loudly.** Owned, equipped, locked, affordable or not, on cooldown, new. Use shape and icon as well as colour (a lock, a tick, a dimmed plate), because a child on a small bright screen will not read subtle tints.
10. **Feedback on every press.** A pressed look, a short scale or colour tween, a sound. Purchases and rewards deserve a bigger moment. Load `transitions-dev` for TweenService timings.
11. **Plan for gamepad and keyboard.** A visible selection highlight, a sensible order between buttons, and key or button hints beside actions where they exist.

## Sizes to start from

- Reference frame 1920 × 1080; safe margin 40–64 from each edge beyond the reserved areas (shipped HUDs sit at about 56; `game-ui` has the measured sizes for HUDs, shops and inventories). Phone check frame 812 × 375.
- HUD text 24–32 on the reference frame (it will scale down); panel titles 36–48; body 24–28. Minimum on-phone result about 14.
- Buttons 64–96 high on the reference frame; hotbar slots 80–96 square with 8–12 gaps.
- Shop and inventory grids: 4–6 columns on desktop, 3–4 on phone; cells square, 12–16 gaps, item picture, name, price row.
- Corner radius 8–16 for a friendly look, 4–6 for a sharper one; outline 2–4.
- Fonts available in Roblox include Builder Sans, Montserrat (what Gotham became), Inter, Nunito, Roboto, Oswald, Fredoka One, Luckiest Guy, Bangers, Titillium Web, Ubuntu, Open Sans, Rubik, Kanit, Merriweather and Roboto Mono. Design with these so nothing has to be swapped.
- A design's font size is not Roblox's TextSize: TextSize is the height of a whole line (Inter 16 is TextSize 19, Oswald 16 is 24). The `sheet` of `export_roblox` gives the converted number.

## In Superpencil

- One top-level frame per screen state at 1920 × 1080 with `layout: "none"`: a HUD is a free composition of anchored clusters. Each cluster inside is an auto-layout frame (`layout: "horizontal"` or `"vertical"`, `gap`, `padding`), which maps to UIListLayout and UIPadding.
- Put a gameplay screenshot as an image fill on a bottom rectangle (and delete or disable it before handing over) so contrast is judged against the real world, not a flat grey.
- Start screens from Roblox's own sizes: the Shapes menu's *Roblox screen…* (or a frame's *Roblox screen* field in the right panel) makes a frame at a Studio Device Simulator size, with `robloxDevice` set. On such frames the canvas shades the top bar (58 px, adjustable in Settings) and the device's notch and home-bar insets; that shading is editor chrome and never exports.
- Mark the remaining reserved areas (thumbstick, jump button, player list) with a locked-looking guide layer: semi-transparent rectangles named `Guide / ...`, and set `enabled: false` on them before export.
- Build slot, item card, currency pill, button and panel as components with `states` (hover, pressed, disabled, plus equipped, locked, selected). Use a `slot` for the panel body so one panel serves shop, inventory and settings.
- Stick to what translates: solid and gradient fills, `cornerRadius`, strokes, shadows, text, image fills. Texture fills translate too: the colour stays a property and the texture becomes one small tile. Blurs, masks, shaders and dashed outlines become images. A frame with a `shape` (cut corners, a notch, a tail) becomes one image behind its contents; with shaped corners only, one small 9-slice serves every size, so use the same corners on all panels.
- Icons: `icon` nodes and custom art from `insert_svg` or AI Pen do not exist in Roblox as vectors. `export_roblox` with action `pictures` finds every layer that has to be an image, saves each once (white icons are tinted in Roblox), and remembers the uploaded ids.
- Say what a layer is when its name does not: `roblox: { as: "button", name: "BuyButton", anchor: "bottom-right" }` on the layer (get_guide topic `roblox`).
- Keep colours and sizes in variables; the same names can become a Luau theme table (`Theme.Accent`, `Theme.Radius`) so the game restyles from one module.
- Make the phone check by duplicating the frame at 812 × 375 and re-anchoring clusters; confirm the thumb areas are clear and the text still reads.
- Never measure a design by eye to build it in Studio. `export_roblox` works out every value: `sheet` lists each object with its exact properties for building by hand, and `check` compares what was built with the design and names every difference. The full export (`build`, which makes and updates it in Studio) is experimental: only when the user asks for it.
- Wire panels with `link` (`dissolve` to open, `"__back"` on close) so the menu flow can be clicked through in Present mode before any Luau is written.

## Check before you finish

- [ ] Nothing sits in the top bar, player list, thumbstick or jump button areas.
- [ ] Every cluster has a named anchor (corner, edge or centre) written in its layer name or a `note`.
- [ ] The phone check frame exists: targets are 44 or more, text is readable, the centre is clear.
- [ ] `screenshot` over the gameplay image: all HUD text is readable against the brightest and darkest parts.
- [ ] Each part that cannot be built from corner, stroke, gradient and shadow is known to be an image (`export_roblox`, action `plan`, lists them).
- [ ] Fonts are ones Roblox has.
- [ ] Owned, equipped, locked and unaffordable states are designed for shop and inventory cells.
- [ ] `lint_design` is clean with the longest item name and the largest currency number.

## Common mistakes

- A web-style design with blurs, masks and thin grey text that cannot be reproduced or read in game.
- Pixel-fixed layout that looks right at 1920 × 1080 and is unusable on a phone.
- HUD elements under the thumbstick or jump button, or tucked behind the top bar.
- Panels that cover the whole screen on desktop for a three-line message.
- Text set to scale with no maximum, ballooning on large screens and vanishing on small ones.
- Every menu with its own layout, close-button position and button style.
- Dozens of uploaded images where a frame with a corner and a stroke would do.
