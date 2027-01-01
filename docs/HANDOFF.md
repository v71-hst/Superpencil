# Hand-over: Superpencil 3.0.1, December 2026

For a Claude Code session in the cloud (claude.ai/code or the Claude app) picking this project up from a session on
the owner's Windows PC. Read this first, then `docs/SKIA_REWORK.md` (its status log is the running hand-over between
sessions) and `tests/README.md`.

## The standalone app (2026-12-30, on `main` since 3.0.0)

The app is the product now; the VS Code extension stays as a finished release and must keep building. Read `docs/APP.md`
first (shape and messages), then `docs/RELEASE_APP.md` (building and releasing).

- `npm run app:build` makes `app/target/release/bundle/nsis/Superpencil_<version>_x64-setup.exe`; `npm run app:check` tests the Rust side.
- `app/core` does everything without a window (files, history, bridge for AI chats, connecting them), `app/desktop/src` the
  windows: `app.rs` (windows, saving, closing), `messages.rs` (what the page asks), `scheme.rs` (pictures beside a design),
  `watch.rs`, `clipboard.rs`, `bridge_host.rs`.
- `src/app`: `Onboarding.tsx`, `Start.tsx`, `Settings.tsx`, `hostApi.ts` (the way to Rust), `state.ts`, and the paint below.
- THE OPENING (designs: `docs/ui-redesign.spen`, row E). White paint is the one idea: it pours in, becomes the bucket, and
  afterwards marks what is chosen or done. `paint.ts` has the shaders (pour, split, reach, keys) and `Painter`, one WebGL
  canvas over the window; `motion.ts` the times and where the paint is at each (`FILM`, pure functions); `stage.ts` runs the
  film, the introduction's paint and the canvas between its two layers (`.intro-under`, canvas, `.intro`). Without WebGL, or
  when the shaders take over 4 s to compile, `flat` is on and CSS draws a plain version. Reduced motion skips the film.
  Pictures: `pictures.ts` and `art/`. The film's and loading screen's CSS is in `app.html`, because it shows before the bundle.
- "Watch the intro" and Settings > "Show the introduction again" both play the film and then all three steps.
- Sounds can be swapped in an installed app, and the window has its own title bar on Windows: `docs/APP.md`, "Sounds" and "The
  window's own title bar".
- PROJECTS (3.0.0): `src/app/Projects.tsx`, `Start.tsx`, `app/core/src/projects.rs`; `docs/APP.md`, "Projects". The owner's copy loads its
  page from a folder: `docs/APP.md`, "The page from a folder".
- Build the page from a path with an upper-case drive letter (`C:\...`); from `c:\...` Vite stops with "No matching HTML proxy
  module found".
- `plugin/` and `.claude-plugin/marketplace.json`: the plugin for Claude Code and Codex, which is also how T3 Code gets it.
- Checked with cargo tests, node and jsdom only. **When this was written the app and its installer had never been started**:
  motion, sound, frame rates, dialogs, the page's security policy in WebView2 and the uninstaller are untried. Nothing was
  ever built on macOS or Linux.
- THE TEXTURE LIBRARY (3.3.0): a library texture is a texture fill whose `kind` is a picture's name (`"IconSwords"`; built-in kinds
  are lower case). `textures/make.mjs <pack folder>` makes `src/textures` (files, thumbnail sheets, `list.ts`, `presets.ts`) from
  the owner's pack; designs name these textures, so add to it and never change one. `render/texturePack.ts` is the list, search and
  presets (also in the MCP server), `render/textureFiles.ts` reads the pictures (drawing never waits: `texture:<kind>` is a
  dependency of the frame, like a still shader; exports call `texturesOf` first), `packPlace` in `render/texture.ts` decides where one
  goes. The extension is built without the files (`vite.config.ts`). In Roblox a place ScaleType has no word for is drawn as a
  picture. The AI searches with `get_guide` topic `textures`, `find`. Tests: `texturelib.mjs`, `texturepanel-dom.mjs`. The picker
  has never been seen on screen.
- Known gaps: updates are announced (`src/app/Updates.tsx`) but not installed, no code signing (Windows shows a SmartScreen warning); a design renamed outside the
  app starts a new version history; a crash loses what was changed since the last save or kept version.

## What this is

A VS Code extension that edits `.spen` / `.pen` design files (pen.dev's JSON format) in a visual editor, plus an MCP
server so Claude Code and Codex chats can read and edit designs. The owner designs Roblox game UI with it and shares it
with a friend. Repository: `v71-hst/Superpencil`. Version **3.0.1** (the app, projects, update card) is the current one, the extension stays at 2.1.3 (`release/superpen.vsix`); the owner makes the GitHub release by hand.

- Editor: React + zustand in `src/`, canvas drawn by Skia (CanvasKit, WebAssembly) in `src/skia/`. There is no other
  renderer.
- Extension host: `extension/extension.ts` (custom editor, per-window HTTP bridge in `bridge.ts`), MCP server in
  `extension/mcp.ts` (32 tools; how-to text in `extension/guide.ts`), design skills in `extension/skills/*.md` (30).
- Browser build for development and tests: `node start.mjs <folder>` serves the editor at
  `http://127.0.0.1:5178/?file=<name>.spen` (`PEN_NO_OPEN=1` keeps it from opening a browser; `PEN_PROD=1` serves the
  production bundle).
- Build: `npm install`, `npm run typecheck`, `npm run package` (writes `release/superpen.vsix`, which is committed:
  rebuild it whenever extension or editor code changes).

## Why this session is in the cloud

Tests drive a headless Chromium through puppeteer. On Windows, a Chromium browser on a new profile tries to sign in to
Windows with a blank password, and Windows counts each attempt as a failed sign-in: ten in ten minutes lock the account.
That locked the owner out of their PC once (2026-11-19). `tests/browser.mjs` seeded each new profile so the check was
skipped. Since Edge 158 that no longer works: on 2026-12-10, four launches made four failed sign-ins (the profiles'
`os_password_last_changed` was overwritten with a real time) and the launches failed. **`tests/browser.mjs` now refuses
to launch on Windows.**

On Linux none of this applies. `browser.mjs` adds the flags a container needs (`--no-sandbox`, SwiftShader for WebGL).
Point it at a browser:

```
npx @puppeteer/browsers install chrome@stable      # prints the path to the chrome binary
export PEN_BROWSER=/path/printed/above
cd tests && npm install && cd ..
```

Keep the Windows block in place. Do not change `browser.mjs` to launch on Windows again unless the owner asks, and if
you work on the cause, do it without starting browsers on their PC.

## What 2.1.3 added: outlines on text, dashed lines

Both were in the file format and silently not drawn.

- `render/paint.ts`: `dashOf` reads `strokeDash` (a list, one number or "6, 4"; odd lists run twice; no gaps = solid) and
  `normalizeStroke` returns it as `dash`. `strokeSide`: dashes with round ends lie on the edge of a shape, whatever
  `strokeAlignment` says, because clipping would halve them. Boxes do not need that: `dashedBox` (`render/geometry.ts`)
  gives the middle of the line, one path round the box or one line per side. Canvas and HTML export use the same paths.
- `painter.ts` `drawOutlinedText`: on text the default is `outer` and round joins (that is what Roblox does). Outer = twice
  the width under the letters; see-through letters are cut out of it; inner = over them, kept inside with a mask. Shadows
  are filters over letters and outline, not the paragraph's own.
- `export/html.ts` `textStroke`: `-webkit-text-stroke` with `paint-order`. CSS has no outline inside letters (it is put on
  their edge) and only one colour for it. Gradient letters get a second copy of the text for the outline.
- `roblox/plan.ts`: `textOutline` (UIStroke, Contextual, only around letters; half the width for one on the edge, left out
  for one inside, both with a note); `drawnBox`: a dashed box takes the way of a shaped one (one picture behind its
  contents) unless the layer is set to Frame; dashed lines and circles are pictures.
- Panel: `DashControls` in `ui/RightPanel.tsx`; text has its own section title (Outline) and is left alone when boxes are
  selected with it. Tests: `stroke-draw.mjs`, `strokepanel-dom.mjs`.

### Also in 2.1.3: textures, pasting pictures, the picture check

None of this has been seen in a real VS Code window yet; the panel was looked at as an HTML import.

- **Textures** (`src/render/texture.ts`, pure): a fill `{ type: 'texture', kind, ... }`. The document keeps the recipe;
  `makeTexture` makes the pixels, always the same ones for a recipe (own random numbers, no `Math.random`). Surfaces and
  patterns are tiles; shading is stretched and scattered (`ditherFor`) as strongly as the colour under it needs, which is why
  every caller passes the fills below. Strength is applied while drawing, so moving the slider makes no new picture.
  `TEXTURES` is the one list of kinds: the panel, the MCP guide topic `textures` and Roblox read it. A design must look the
  same after an update, so do not retune a kind once it is released: add another.
- Drawn by `skia/textures.ts` (shader per picture, `resetTextures` with the other caches), `paint.ts` (CSS),
  `export/html.ts` (SVG patterns; textures used twice become CSS variables), `render/paintFills.ts` (under a shader).
- Roblox (`plan.ts` `texture()`): the colour stays BackgroundColor3; ImageLabel with ScaleType Tile + TileSize, or Stretch for
  shading; one-colour textures are uploaded white and tinted. `Picture.png` holds the finished file.
- Panel: `ui/TextureControls.tsx`, opened from the paint popover (`onTexture`). Choosing Texture on the lowest paint puts it
  over that paint, on a higher one it replaces it.
- **Pictures** (`src/editor/pictures.ts`): paste and drop. Where a picture may come from, in this order: files of the paste
  event, `navigator.clipboard.read()`, the extension (`extension/clipboardPictures.ts`: PowerShell, osascript, wl-paste /
  xclip; only reads). The mac and Linux ways were never run.
- **Picture check** (`src/editor/pictureCheck.ts`, pure, used by `lint.ts`): bands, cut-off shading, light rims, too few
  pixels. Tried on 1202 real pictures, 5% are named. `node tests/picturecheck.mjs a.png b.png` says what it finds.
- Tests: `texture-draw.mjs`, `texturepanel-dom.mjs`, `picturecheck.mjs`, `pictures-dom.mjs`.

## What 2.1.2 added: SVG Playground (used in jsdom, never seen in a real browser yet)

A frame or rectangle can have `shape`, a recipe in words (`corners: round 18`, `top: notch(center, 84, deep 34, smooth 14)`).
The box gives the size, the recipe the corners and edges in pixels. pen.dev and older versions keep the key and draw a box.

- `src/model/shape.ts` (pure): reads, writes, scales and draws recipes. `shapeOutline` gives the path, how far it sticks out
  of the box (`over`: tails and tabs lie outside it, contents never move) and where each feature is (`placed`). Reading
  never throws: what it cannot use is in `problems`. `shapePresets.ts` has the 38 library shapes, in canonical text; the MCP
  guide topic `shapes` is generated from them. `shapeEdit.ts` is what handles, chips and fields do to a recipe.
- Drawing: `painter.ts` (`recipePath`), `shaderFills.ts`, `offscreen.ts`; exports: `export/html.ts`, `export/svg.ts`,
  `roblox/plan.ts` (`shapedBackground`: one picture behind the contents, a 9-slice when only corners are shaped).
- Editor: `ui/Playground.tsx` (whole window, `store.modal === 'playground'`), `ui/ShapeControls.tsx` (fields, shared with the
  design panel), `ui/ShapeHandles.tsx` (handles, shared with the canvas), `editor/playground.ts` (in, out, saved shapes in
  localStorage `pen.savedShapes`, Turn into points).
- Layer ids: `applyOperations` gives new ids to inserted layers whose id is taken, follows them for the rest of the batch and
  returns `renamed`.
- To look at first in a browser: the handles on the canvas beside the resize handles, dragging a chip onto an edge, the
  top bar at 1180 to 1300 px, the Playground at 620 and 420 px, Ctrl+Z in VS Code while it is open.

## What 2.1.1 added: Export to Roblox (the dialog has not been run in a browser yet)

`src/roblox/` is pure (node tests), `src/editor/robloxExport.ts` connects it to the open design, `src/ui/RobloxExport.tsx`
is the dialog and the "In Roblox" section, `export_roblox` in `extension/mcp.ts` is the AI's side.

- `plan.ts` makes the tree of Roblox objects from the layout engine's boxes; everything else is written from that plan:
  `luau.ts` + `runtime.ts` (the script), `model.ts` (`.rbxmx`), `sheet.ts` (text for building by hand).
- `PROPS` in `runtime.ts` is a numbered list: **only add at the end**. Objects in people's places refer to nothing in it,
  but a script and its data must agree.
- An update compares three things: the design now, what was set last time (attribute `SuperpencilLast`) and what is in
  Studio. What the user changed stays unless the design changed the same property. `SuperpencilKeep = true` on an object
  protects it and all in it. Objects without the attribute `Superpencil` are the user's and are never touched.
  Names and parents go through the same comparison. Objects from a `.rbxmx` have `SuperpencilMade` (the raw values) until the
  script first runs. Of several objects with the same mark, the one in the parent it was made in is the original.
- Settings live in the design: `roblox: { as, name, anchor, image, export: { resize, lists, into, pictures } }` on a layer,
  `robloxImages: { "<picture id>": "rbxassetid://…" }` on the document. A picture's id comes from its art, so new art is
  a new upload.
- Found out in Studio (December 2026), do not "correct" these: `TextSize` is the height of a line, whole numbers only
  (Studio cuts 23.7 to 23) and 100 at most; text has no size until it is on a screen; `UICorner` does not cut off children
  (a CanvasGroup does) and does nothing on a ScrollingFrame; UIShadow, one radius per corner, `BorderStrokePosition` and
  radial / conical gradients exist; Studio cannot reach 127.0.0.1 through HttpService, its `upload_image` tool can;
  a child's fraction in a ScrollingFrame is one of the whole canvas, but a fraction in `CanvasSize` is one of the frame's parent.
- Checked in Studio with objects in memory only: a test shop (47 objects) and a real HUD, every layer where the design has
  it, updates and compares as intended. Not checked: the dialog itself, uploading a picture, a live game on a phone.

## What 2.1.0 added (none of it has been run in a browser yet)

Written on the owner's PC, where no browser may run, so all of it was checked by typecheck, node tests and reading only.

- **Version history** ("…" > Version history): `extension/history.ts` (files in `~/.pen-editor/history`),
  `src/editor/history.ts` and `historyCore.ts` (pure), `src/ui/VersionHistory.tsx`.
- **See it on every device**: a panel docked at the bottom (`store.modal = 'devices'`, not a dialog).
  `src/editor/devicePreview.ts` (pure: sizes, problems), `deviceShots.ts` (pictures; shared with MCP
  `screenshot devices`), `src/ui/DevicePreview.tsx`. `offscreen.ts` takes an optional `root` that is not in the document.
- **Export everything**: `src/editor/exportAll.ts` (pure: what is offered, names), `exportRun.ts` (the job, outlives the
  dialog), `extension/exportFolder.ts` (the only place that writes; the webview never sends a folder path).
- **Colours in this design**: `src/editor/docColors.ts` (pure), `src/ui/DocColors.tsx`, in `ColorPicker.tsx`.
- **Tidy up / Make auto layout**: `src/model/tidy.ts` (pure), `src/editor/tidy.ts`.
- **9-slice pictures**: fill keys `slice: [left, top, right, bottom]` (pixels of the picture) and `sliceScale`, next to
  `mode: "stretch"`. `src/model/slice.ts` (pure: pieces, the guess), drawn in `painter.ts` drawFill, set in
  `src/ui/SliceControls.tsx`; HTML export uses `border-image`, Roblox export SliceCenter. A picture on an ellipse or path
  exported as SVG falls back to stretching.
- **Swap component**: `src/model/swap.ts` (pure: what carries over), `src/editor/swap.ts`, `src/ui/SwapComponent.tsx`,
  `apply_operations` op `swap`.
- **Rename many**: `src/model/rename.ts` (pure), `src/editor/rename.ts`, `src/ui/RenameMany.tsx`.
- **Comments to Claude**: `src/editor/comments.ts`. Messages can be a `note` (for the user only). Only comments sent from
  this editor (localStorage `pen.sentComments`) are pushed to a chat by the message hook or `comments wait_seconds`: a
  design made by someone else must not be able to talk to the user's Claude. Keep it that way.
- **First-run guide**: `src/ui/Tour.tsx` (localStorage `pen.tourSeen`; not offered when `navigator.webdriver` is set).
- **Narrow panes**: `src/editor/chromeSpace.ts` decides which panels show (both from 900 px, one from 620 px, below that
  only when asked) and holds `CHROME` and the insets `zoomToRect` and the edge scroll use. Never write
  `leftOpen` / `rightOpen` directly: use `showPanel` / `togglePanel`. The design panel's own switch is
  `src/editor/designPanel.ts` (localStorage `pen.designPanel`): once hidden, nothing but the user may open it.
- **Keyboard**: `pressable()` in `common.tsx` for controls that are not buttons, `src/editor/keyNav.ts` (Space / Enter
  press a control only when Tab was used to reach it), `:focus-visible` rings in `styles.css`.

Look at first, with your eyes: the top bar at 420, 520, 640, 700, 801 and 961 px (its widths were estimated), the Light
theme, the device panel's height in a short window, the export dialog, the colour lists under the picker.

## What 2.0.0 changed (none of it has been run in a browser yet)

A redesign in the style of the owner's other extension, SuperWire. The mock-ups are row D of
`docs/ui-redesign.spen` (D1 a layer selected, D2 right-click menu, D3 Ctrl+P, D5 nothing selected, plus a kit with
the motion spec). Ignore D4 and the other Superparticles frames: that project is shelved.

- **Chrome** (`src/styles.css` tokens at the top; `src/ui/Chrome.tsx` TopBar): panels float with a 12 px gap, radius
  22, a lit top edge; the top bar is a row of pills (`.topbar` is no longer an `.island`, so the canvas guards in
  `Canvas.tsx` / `LeftPanel.tsx` test `.island, .topbar`). The active tool shows its name. Present is the one blue
  button (`--action`). Panels are near-opaque on purpose: no `backdrop-filter`, which would cost a GPU pass per frame.
- **Space the chrome takes**: `CHROME` in `src/editor/ops.ts` (top 68, side 264 + 2 × 12), used by `zoomToRect` and
  the edge auto-scroll. The design panel is now open whether or not anything is selected.
- **Nothing selected**: `src/ui/StartPanel.tsx` lists next steps with shortcuts.
- **Panel headers**: a small grey kind line over a big name (`kindLabel` in `RightPanel.tsx`; `.lp-head` in
  `LeftPanel.tsx`). Plain section names: Line up, Look, Text, Shadow and blur, When clicked, Notes for AI;
  "Fit width to content" instead of "Hug".
- **Menus** (`src/ui/common.tsx`): items can hold `items` (a submenu) and `{ heading }`. The right-click menu
  (`ContextMenu.tsx`) puts the copy variants under "Copy as" (Node ID, Name, PNG picture, SVG code, Style only), and
  has "Select the same" and "Paste more ways" submenus; Delete is last.
- **Motion** (end of `styles.css`): `cubic-bezier(.2,.8,.2,1)`, 120 ms / 240 ms, press scales .975 / .94, rise-in for
  panels, menus, dialogs and toasts; off under `prefers-reduced-motion` and VS Code's `body.vscode-reduce-motion`.
- **Dotted canvas**: `src/ui/DotGrid.tsx`, an oversized tiled box under the Skia canvas moved by a transform; spacing
  18–36 px, dots 0.6–1 px; Zoom menu > Background dots (localStorage `pen.dots`).
- Tests changed for it: `crosscopy.mjs` opens Copy as > Node ID; `features.mjs` looks for the section "Text".

Things most likely to break, check these first: tests that click fixed screen points (the right panel now always
covers the right 288 px; `stress.mjs`, `crosscopy.mjs` "Paste here" at 600,500), anything that measured the old
40 px bar or 248 px panels, submenu clicks (the top menu ignores pointer-downs inside `.menu.sub`), and the Light
theme, which nobody has looked at. Take screenshots with `tests/uishot.mjs` and look at them.

## First job: run the tests that could not run on the PC

Nothing below has been run in a browser since 1.3.0, and 2.0.0 changed the whole chrome and 2.1.0 added to it. Start the server on a folder of **copies** (several scripts edit the
file they open):

```
mkdir -p /tmp/t && cp tests/fixtures/features.pen /tmp/t/
PEN_NO_OPEN=1 node start.mjs /tmp/t &
U="http://127.0.0.1:5178/?file=features.pen"
```

Restart the server after editing any file in `src/` before running suites that import `/src` modules (features, v1,
aipen, qol, crosscopy, smoothzoom...): Vite serves the edited module under a new URL, the test gets a second copy, and
layer lookups come back empty.

What to run and what was expected last time (full list with arguments in `tests/README.md`):

| Suite | Last result | Notes |
|---|---|---|
| `uishot.mjs $U <out prefix>` | screenshots | look at both themes, menus, a narrow pane: first look at 2.0.0 and 2.1.0 |
| `tidy-unit`, `colors-unit`, `devices-unit`, `export-unit`, `history-unit`, `rename-unit`, `slice-unit`, `swap-unit`, `comments-unit`, `slice-draw`, `roblox-unit`, `roblox-draw`, `textfill-draw`, `shape-unit`, `shapeedit-unit`, `shape-draw`, `playground-unit`, `playground-dom`, `ids-unit` | all pass | no browser; `slice-draw` and `textfill-draw` run the real painter with Skia in node |
| `tidy.mjs $U`, `colors.mjs $U <shot dir>`, `devices.mjs $U <shot dir>`, `exportall.mjs $U <shot prefix>`, `history.mjs $U`, `extras.mjs $U <shot dir>` | **never run** | new in 2.1.0; a failure can be the test's own mistake: check both |
| `features.mjs $U` | 20 | its Roblox check was rewritten for 2.1.1 and has not run |
| `v1.mjs $U <shot dir>` | 55 (49 without the private Figma samples) | the samples are not in the repo |
| `aipen.mjs $U <shot dir>` | 17 | |
| `qol.mjs $U` | 16 | paste in place, styles, matching, PNG, edge scroll, saved views, Ctrl+P, Roblox screens |
| `crosscopy.mjs $U` | 16 | copy between designs, right-click menu, `extension/copyAssets.ts` |
| `smoothzoom.mjs $U` | 21, later 23/24 | the camera; the flick-coast check failed in a container before; see `PEN_PERF=1` |
| `hidetoggle.mjs $U` | 9 | layer hide / show |
| `vectorize.mjs $U <shot dir>` | 5 | smooth traced outlines |
| `stress.mjs $U 150 7` | 0 issues | random pan / zoom / select / drag / MCP |
| `video.mjs $U` | 15 (14 without ffmpeg) | `read_video` |
| `claudeconfig.mjs` | 9 | no browser; MCP registration without the `claude` command |
| `skills.mjs`, `mcpcalls.mjs` | 13, 47 | no browser; `npm run build:mcp` first |

The five commits made in a cloud session on 2026-12-06 (camera during drag-pan, performance mode, hide / show, MCP 45 ->
32 tools) were tested there; the 1.3.0 features above were last tested on the PC before them. Software WebGL makes frame
times meaningless in a container: judge correctness, not speed.

`vectorize-logo.mjs` needs a served copy of `media/icon.spen` with `media/logo-source.png` next to it.
`imagetools.mjs` and the Figma checks need private fixtures that are not in the repo; skip them.

Report each suite's numbers in the status log of `docs/SKIA_REWORK.md`. A failure that is a test-timing problem in the
container (it passes on a real machine) should be said to be that, with the evidence, not hidden.

## Not yet checked inside real VS Code

The owner checks these by hand; list them for them rather than claiming them:
the 2.0.0 look as a whole (the owner has seen the dark theme and the dots, not the Light theme or every menu), Ctrl+P (VS Code may take it), Alt+1–9 saved views, Copy as PNG (the extension writes the picture to the clipboard
through PowerShell), copying between two open designs (VS Code's clipboard path), `read_video` decoding H.264 MP4, and
the 1.3.1 MCP registration on the friend's PC (still in 2.1.0), and from 2.1.0: the export folder dialog and "Open the
folder", restoring a version and taking it back with Ctrl+Z, how fast the device panel follows edits.

## Next project: a standalone app, sharing everything with the extension

The owner wants Rust and a standalone app, with every update reaching both the app and the VS Code extension from one
codebase. Agreed shape:

```
VS Code tab ──── VS Code host (files, clipboard, Claude) ──────┐
                                                               ├── same editor UI + Skia ── shared Rust backend
Standalone app ── Tauri host (Rust: window, files, menus, Claude) ┘   (file format, editing, layout, MCP logic)
```

1. A Tauri app around today's editor: open / save `.spen` and `.pen`, recent files, and the MCP connection, so Claude
   (including the Claude desktop app) can work with designs without VS Code. The editor already talks to its host through
   `src/editor/host.ts` (VS Code) and the dev server's `server/fsPlugin.ts` (browser build); the app is a third host.
2. One GitHub Actions workflow that builds the `.vsix` and the app installers from the same commit with the same version.
3. Move the core to Rust piece by piece, compiled to WebAssembly for the editor and natively for the app: the file
   format first, then editing operations (`src/model/operations.ts`), layout, the MCP tool logic. The tests decide that
   nothing changed after each piece.
4. Later and only if huge files need it: native Skia (`skia-safe`) in the app; VS Code keeps CanvasKit.

Open question for step 3: the MCP server runs on Node today. A Rust MCP server means per-platform `.vsix` builds; keeping
Node means the app needs Node. Decide with the owner.

Check current versions of Tauri, its WebView2 requirements, `wasm-bindgen` and `skia-safe` before choosing; do not rely
on memory for their APIs.

## The owner's rules

- **Ask before every `git push`.** The owner tests the build first and then says "push". Commit freely; in the cloud,
  work on a branch and say what is on it.
- Never test on the owner's real design files; use copies.
- Roblox export is experimental and must never become the default way designs reach Roblox: an AI may use `plan`, `sheet`,
  `pictures` and `check` while building by hand, but `build` and `file` only when the user asks.
- AI Pen: the connected AI is the pen (no sign-in or API keys). Drawing and design work in a file uses Superpencil's own
  MCP tools, never ad-hoc helper scripts.
- UI look: "sleek, minimal, straight to the point", not AI-looking (neutral greys, one blue accent, no gradients or
  sparkle icons in the chrome).
- Measure before and after any performance change.
- The owner makes GitHub releases by hand: give them the tag, title, the file (`release/superpen.vsix`) and notes.
- Commit messages end with the co-author line the session's instructions give.
- Plain, short explanations; say what was not checked.
