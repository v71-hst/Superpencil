# Tests

Browser-driven checks for the editor: puppeteer-core drives a headless Chromium-based browser against the editor
running from `node start.mjs <folder>`. None of this ships in the extension.

```
cd tests && npm install && cd ..
PEN_NO_OPEN=1 node start.mjs <folder with copies of test files>
node tests/<script>.mjs "http://127.0.0.1:5178/?file=<name>.pen" [more arguments]
```

**Start browsers only through `browser.mjs`.** A Chromium browser (Edge, Chrome) started on a new, empty profile
tries to sign in to Windows with a blank password to see whether the account has one. Windows counts that as a failed
sign-in, and ten of them in ten minutes lock the account: this locked a developer out of their own PC. `launchOptions()`
and `newProfile()` hand out profiles that skip the check, and refuse to start a browser when failed sign-ins are
already piling up. `lockout.mjs` checks both.

Always work on copies: several scripts edit the file they open. `browser.mjs` picks the browser (Edge or Chrome if
installed, or the executable named in `PEN_BROWSER`).

**One renderer.** Since 2026-11-20 the canvas is drawn by Skia only (the DOM renderer and `&renderer=` are gone; see
docs/SKIA_REWORK.md, "Skia only"). The suites that tested the DOM renderer's own machinery or compared Skia against it
(`blank`, `images`, `invisible`, `layout-diff`, `overview`, `paint-diff`, `lodswitch`, `zoomout`, `imgzoom`, `svgretain2`)
were removed with it; their last results are in the status log.

`features.mjs` and `aipen.mjs` import `/src` modules and need the dev server. The memory and trace scripts are
closer to the real extension with `PEN_PROD=1 node start.mjs <folder>` (a production build with test hooks).

## Pass/fail suites

| Script | Checks | File to open | Expect |
|---|---|---|---|
| `errs.mjs <url>` | Page errors on load. Run first after changing imports | any | no errors |
| `features.mjs <url>` | States, prototypes, snapping, gap handles, mixed selection, comments, review, lint, find and replace, Roblox export | copy of `fixtures/features.pen` | 20 PASS |
| `aipen.mjs <url> <shot dir>` | AI Pen requests, drawing passes, replay | copy of `fixtures/features.pen` | 16 PASS |
| `drawcheck.mjs <url> <shot dir>` | `check_drawing` finds stroke ends just off the line they meet | copy of `fixtures/features.pen` | 7 PASS |
| `subpixel.mjs <url> <shot dir>` | Shapes at fractional coordinates line up when zoomed in | copy of `fixtures/features.pen` | 1 PASS |
| `hiddentab.mjs <url>` | Screenshots of a background tab return; background tabs unload and come back | any file with frames | 6 PASS |
| `zoomglide.mjs <url> [runs]` | Frame times while wheel-zooming (Ctrl+wheel notches every 60 ms, in then out): p50 / p95 / worst, frames over 25 / 50 ms, long tasks. `PEN_ZOOM='{"smoothness":0}'` sets zoom settings, `PEN_PROFILE=1` prints the top functions and who forces layout | a `make-big.mjs` design, `PEN_PROD=1` | compare builds on the same PC |
| `qol.mjs <url>` | Paste in place, replace with clipboard, copy / paste style, select matching, copy as PNG, auto-scroll at the canvas edge, saved views (Ctrl+Alt+1 / Alt+1), the quick switcher (Ctrl+P, `>` commands), Roblox screens (device size, top bar and notch shading, portrait, overlay off) | any design (dev server: imports /src); writes and removes `__qol.spen` | 16 PASS |
| `tidy-unit.mjs` | Tidy up's arranging: rows, columns, grids, a title over buttons, spacing, 2000 shaken grids, thousands of random messes without overlaps. No browser | none | 27 PASS |
| `tidy.mjs <url>` | Tidy up in the editor: panel, Ctrl+Alt+T, Shift+A, one undo step, groups with text, a tick box and Space | any design (dev server); writes and removes `__tidy.spen` | all PASS |
| `rename-unit.mjs` | Rename many: reading order, patterns, suggested names. No browser | none | all PASS |
| `slice-unit.mjs` | 9-slice: the nine pieces, finding the lines, the Scale tool. No browser | none | all PASS |
| `slice-draw.mjs [png]` | 9-slice drawn by the real painter with Skia in node: corners, no gaps at 7 zooms. No browser | none | all PASS |
| `startup-unit.mjs` | The whole editor loads without a circular import, and the new dialogs draw what they should. No browser | none | 11 PASS |
| `swap-unit.mjs` | Swap component: what carries over to the new one, what cannot be swapped. No browser | none | all PASS |
| `comments-unit.mjs` | Comments sent to Claude (and the ones that must not be), the swap operation and undo, on the editor's store. No browser | none | all PASS |
| `extras.mjs <url> <shot dir>` | Rename dialog, swap dialog, 9-slice controls, asking Claude, the guide, with screenshots | any design (dev server); writes and removes `__extras.spen` | never run |
| `colors-unit.mjs` | Colours in this design: counting, replacing, making variables, timing on 40,000 layers. No browser | none | 39 PASS |
| `colors.mjs <url> [shot dir]` | The lists under the colour picker, undo steps, the right-click menu, replace, variable, a short window | any design (dev server); writes and removes `__colors.spen` | all PASS |
| `devices-unit.mjs` | See it on every device: sizes, the problems found, the document left untouched. No browser | none | 47 PASS |
| `devices.mjs <url> <shot dir>` | The device panel: pictures, problems, turning, larger view, Make this a screen | any design (dev server) | all PASS |
| `export-unit.mjs` | Export everything: what is offered, names, collisions, sizes, path safety. No browser | none | 47 PASS |
| `exportall.mjs <url> [shot prefix]` | The export dialog, real pictures, Cancel, narrow and light layouts | any design (dev server) | all PASS |
| `roblox-unit.mjs [--script <file> [mix]]` | Export to Roblox: what a design becomes (anchors, lists, text sizes, gradients, pictures, buttons, screens and panels), the script, the Studio file, odd designs. `--script` writes the script of the test design for trying in Studio. No browser | none | all PASS |
| `shape-unit.mjs` | Shape recipes: reading, writing, outlines, all 38 presets at odd sizes. No browser | none | all PASS |
| `shapeedit-unit.mjs` | What handles, chips and fields do to a recipe. No browser | none | 31 PASS |
| `shape-draw.mjs [png]` | Shapes drawn by Skia in node (fill, outline, shadows, clipping, masks) and in the Roblox export; with a file name it also draws every preset. No browser | none | 24 PASS |
| `playground-unit.mjs` | SVG Playground in and out of a design, saved shapes, Turn into points, the HTML of a shape. No browser | none | 29 PASS |
| `playground-dom.mjs` | SVG Playground used by hand in a simulated page (jsdom): library, handles, fields, undo, the canvas handles, the design panel. It cannot see what things look like. No browser | none | 48 PASS |
| `ids-unit.mjs` | Inserted layers whose ids are taken: new ids, the rest of the batch follows, the chat is told. No browser | none | 14 PASS |
| `textfill-draw.mjs` | Text with a gradient fill, drawn by Skia in node: the letters carry it and nothing is painted behind them. No browser | none | 4 PASS |
| `stroke-draw.mjs [png]` | Dashed outlines and outlines of text, drawn by Skia in node, and in the HTML export, SVG import and Roblox export; with a file name it draws a sheet of them. No browser | none | 46 PASS |
| `strokepanel-dom.mjs [folder]` | The Stroke and Outline sections of the design panel used by hand in a simulated page (jsdom). No browser | none | 17 PASS |
| `texture-draw.mjs [png]` | Texture fills: every kind is made, tiles without a seam, shading without bands, drawn by Skia in node, exported to HTML, SVG and Roblox. No browser | none | 35 PASS |
| `texturepanel-dom.mjs [folder]` | Texture in the paint popover used by hand in a simulated page (jsdom), with the library, its search and the gradient presets. No browser | none | 33 PASS |
| `texturelib.mjs [png]` | The texture library: a file for every texture, reading them when needed, each way of placing one drawn by Skia in node, the HTML, SVG and Roblox exports, and the AI's search. No browser | none | 37 PASS |
| `picturecheck.mjs [pictures]` | Lint's look at pictures: finds bands, cut-off glows, light rims and too few pixels, and leaves good ones alone; with picture files it says what it finds in each. No browser | none | 17 PASS |
| `pictures-dom.mjs` | Pasting and dropping pictures (jsdom), and the script that reads the Windows clipboard, on its own data. No browser | none | 28 PASS |
| `apphost-dom.mjs` | The editor inside the Superpencil app: messages to and from Rust (played by the script), order, undo, Save as, the file menu, the theme, dropped designs; and that VS Code notices none of it (jsdom). No browser | none | 71 PASS |
| `looks.mjs` | The app's dark and light looks (src/app/looks.css): each is complete, its text has a contrast of 4.5 or more, and the loading screen has its colour from the first moment |
| `start-dom.mjs` | The app's loading screen, title film, introduction, start page, projects and settings, with and without a graphics card, its sounds and the window's own buttons (jsdom; Rust, WebGL and the sound card played by the script). Six parts run side by side. No browser | none | all PASS |
| `bridge-rust.mjs` | The built MCP server against the app's Rust bridge. Needs cargo | none | 28 PASS |
| `history-rust.mjs` | Version history written by the extension's code and by Rust, at the same time. Needs cargo | none | all passed |
| `app-preview.mjs` | Writes those screens as plain pages to `dist/app-preview/`, to import with `import_html` and look at; `--paint` leaves room for the shader's paint | none | files |
| `roblox-draw.mjs` | The pictures the Roblox export needs, drawn by Skia in node: size, white copies, nothing cut off. No browser | none | 5 PASS |
| `history-unit.mjs` | Version history: which versions are kept, what differs, the files on disk, the extension side with a stand-in for VS Code. No browser | none | 94 PASS |
| `history.mjs <url>` | Version history in the editor: keeping, looking, restoring, undo | any design (dev server) | all PASS |
| `vectorize.mjs <url> [shot dir]` | Vectorize gives smooth outlines: a ring and a cornered block with a hole traced the old way and the new way; far fewer pieces, no tiny notch segments, still matches the picture, corners stay sharp | any design (dev server: imports /src) | 5 PASS |
| `vectorize-logo.mjs <url> [shot dir]` | Vectorize on the real AI picture in `media/icon.spen`: old and new trace scored against the hand-cleaned logo in the same file (match, number of pieces), old / new / clean saved side by side. `FIT='{...}'` tries other fitting settings | a copy of `media/icon.spen` with `logo-source.png` next to it (dev server) | 3 PASS |
| `crosscopy.mjs <url>` | Copy and paste between designs (instances of missing components detached, variables added, placed in view, same-design pastes keep instances), the right-click menu on the canvas and layer rows (selects what was clicked, Copy node ID, Paste here), and the extension's file copying (`extension/copyAssets.ts`) | any design (dev server: imports /src); writes and removes its own `__cc-*` files | 16 PASS |
| `smoothzoom.mjs <url>` | The camera (smoothZoom.ts): a wheel notch glides to one step, the point under the pointer stays put, fast notches add up, Ctrl+Shift fine step, pinch applied as it comes, Z + drag, settings kept after reload, "wheel zooms" swaps pan and zoom, a view change from elsewhere stops the glide, wheel scrolls glide and touchpad scrolls follow at once, a flick-pan coasts and a press catches it, zoom to fit travels and lands exactly, arrows pan with nothing selected, Classic style moves everything at once, zooming mid-pan keeps the grabbed point under the pointer. `PEN_PERF=1`: the same with performance mode on | any design (dev server: imports /src) | 24 PASS (the flick-coast check can be flaky on a slow machine) |
| `hidetoggle.mjs <url>` | Hide / show (ops.ts setLayersHidden): the layers-panel eye shows a layer its component hides inside an instance and hides it again, a double-click on the eye toggles twice without opening rename, Ctrl+Shift+H hides then shows a mixed selection as a whole | any design (dev server: imports /src); adds test frames, use a copy | 9 PASS |
| `framestatus.mjs <url> [shot.png]` | Out of date / up to date (editor/frameStatus.ts): Alt+R / Alt+G mark and clear, undo, a layer inside a screen marks the screen, the canvas outline and tag (none on small frames), the design panel, the right-click menu, the layers dot, and a screenshot of the frame without the marker | any design (dev server: imports /src); adds test frames, use a copy | 14 PASS |
| `mcpcalls.mjs [mcp.cjs]` | The built MCP server against a fake VS Code bridge: every merged tool (sections, comments, selection, variables, asset, file, lint_design, editor_debug, ai_pen_requests, design_skills) calls the right editor method with the right parameters and takes the edit lock only when it writes; get_guide topics, the Roblox export's files and picture addresses | none (`npm run build:mcp` first) | 47 PASS |
| `video.mjs <url> [shot dir]` | `read_video`: a recording made in the page (no length in its header) and, with ffmpeg on the PATH, an H.264 MP4; size and length, the default sheet, frames at exact times, cell positions, every / start / end, several sheets, unreadable files | any design | 15 PASS (14 without ffmpeg) |
| `imagetools.mjs <url> <shot dir>` | `analyze_image` / `compare_to_reference` | copy of `fixtures/features.pen`; needs two reference files that are not in the repo | 16 PASS |
| `skia-smoke.mjs <url>` | Skia layer: no layer is a page element, draws and reads back, survives a lost graphics context, draws in software (read back too) when it never returns | copy of `fixtures/features.pen` | 11 PASS |
| `full.mjs <url> [shot dir]` | Skia full mode (stage 4): frames drawn from pictures with no DOM inside, on screen the same as the off-screen render, layer boxes from the layout engine, hover/click/deep-select reach layers, text editing (frame goes DOM while edited), edits re-record, agent screenshot, far-zoom copies, fallback when the context is lost for good with 0 CanvasKit objects left | a `make-big.mjs` file | 14 PASS |
| `sharpen.mjs <url> [shot dir]` | Skia's two sizes of pictures: zoomed out only the small versions are held, a picture seen close up gets a larger one and matches a page opened close up, larger ones are let go again when nothing needs them, and no frame flashes its flat colour meanwhile. About 90 s | a `make-big.mjs` file with big pictures (`make-big.mjs big2k.spen 60 3 12 2048`) | 11 PASS |
| `htmlexport.mjs <url> [out dir] [threshold=97] [max frames=200]` | The HTML exporter (`src/export/html.ts`, boxes from the layout engine) against how Skia draws the same frame (the agent's screenshot): the exported page rendered in a fresh tab at the screenshot's size and scored with `compare()`, per top-level frame; writes the HTML and a side-by-side image. Shader fills and effects can't be HTML, so frames with them score lower | copies of `fixtures/features.pen`, `examples/showcase.spen` (with its `scripts/` and `shaders/`) | features 100%, showcase 97.7% (2026-11-20; against the old DOM-clone export it was 100% / 99.7%, layout.pen 98.0%) |
| `v1.mjs <url> [shot dir]` | The 1.0 features: Scale tool, Alt + hover distances, image crop, masks, gradient and mesh handles, path point editing and pen curves, slots, libraries, remove background, HTML import, Figma import (file, dialog, paste, hand-over from the MCP tool). Adds its own layers far from the file's content. Run it with `&renderer=dom` and without. Needs the dev server. The Figma checks are skipped unless `dev/fixtures/figma/` holds `structure.fig`, `stacks_wrap.fig` (from sketch-hq/fig2sketch `tests/data/`) and `frame-with-r-g-b-rect.clipboard.html` (from gridaco/grida `fixtures/test-fig/clipboard/`); they are other people's files, so they are not in this repository | copy of `fixtures/features.pen` | 55 PASS (49 without the Figma samples) |
| `claudeconfig.mjs` | Registering with Claude Code without the `claude` command: only its own entry changes, broken files are left alone, an entry an open chat overwrote is put back. Temporary files only, no browser | none | 9 PASS |
| `plugin.mjs` | The plugin for Claude Code and Codex (`plugin/`): its manifests agree, and `launch.cjs` starts the installed server, explains itself when there is none, and keeps quiet when the app connected Claude Code already. A temporary home folder only, no browser | none (`npm run build:mcp` first) | 18 PASS |
| `skills.mjs [mcp.cjs]` | Design skills through the built MCP server: the index, each skill whole, aliases, unknown names, the prompts, and that every tool a skill mentions exists. No browser; run `npm run build:mcp` first | none | 13 PASS |
| `fig-import.mjs [--out <folder>] [--page <name>] [--all-pages] <file.fig \| clipboard.html> ...` | Figma import on real files: converts each one, checks the result is a valid design (unique ids, known node types, numbers that are numbers, pictures present) and reports how many auto layout children land where Figma had them. No browser. Bring your own `.fig` files | none | `invariants: OK` per file |
| `csp-srcdoc.mjs` | HTML import's sandboxed iframe loads and can be measured under the VS Code webview's content security policy (keep the list in the script the same as `extension/extension.ts`) | none | 3 PASS |
| `firstshot.mjs <url> [delay ms]` | The first capture of a picture layer is not blank: picture files are made to arrive late (as inside VS Code), then a picture layer is measured and screenshotted straight after the page opens. Run it with `&renderer=dom` and without | a design with picture fills from files (`img15.pen`) | 3 PASS |
| `docindex.mjs [edits] [seed]` | The shortcuts that keep editing fast on big designs give the same answers as the plain versions: the document index and the layer-tree index brought up to date after an edit against ones built whole, and `locate()` inside an edit against a plain search, over thousands of random edits (properties, add, remove, move, reorder, components, repeated ids, undo). No browser | none | 4 PASS |
| `shaderfill.mjs <url> [shot dir]` | Still shader fills drawn by Skia: every frame of a design full of them is drawn by Skia, the fill is on the canvas, a larger version is made when it is shown large, changing a uniform redraws it without the frame leaving Skia, and a frame with an animated shader stays with Skia and moves (a live texture). Also run `paint-diff.mjs` on the same design (100% expected) | a `make-shaders.mjs` design | 8 PASS |
| `sksl.mjs <url> <shader files...>` | Design shaders translated to SkSL (`src/skia/sksl.ts`) against the WebGL engine: each shader run both ways with the same inputs and the pixels compared; animated ones only checked to compile; one that can't be translated or that Skia rejects keeps WebGL | a design in the shaders' folder | PASS per shader (99%+ of pixels within 6/255) |
| `editrec.mjs <url> [edits=40]` | Edit cost on a big board: one layer deep inside the largest top-level frame edited again and again, with re-recording time per edit (layout included); then the board on screen, made from its layers' reused pictures, compared with the board recorded afresh after the edits, after moving it and after an edit in another layer. `PROFILE=1` adds top self-time functions | a big file (big.spen) | 3 PASS, 0 pixels differ |
| `lockout.mjs` | Starting test browsers makes no failed Windows sign-ins, and no script starts a browser on a profile of its own. Run it after touching `browser.mjs` or adding a script that launches a browser. Windows only | none | 2 PASS |
| `stress.mjs <url> [steps] [seed]` | Random pan, zoom, select, drag and MCP actions | a big file | 0 page errors, 0 view jumps, 0 unexpected view changes |

## Measuring and looking

| Script | Use |
|---|---|
| `make-big.mjs <out.spen> [frames] [seed] [pictures] [pictureSize]` | Writes a seeded synthetic design (320 frames ≈ 40,000 nodes by default) plus generated pictures in `images/`, for big-file tests without anyone's real design. Pictures over 512 px get a fine checker pattern, so a test can tell a sharp drawing from a blurry one |
| `make-shaders.mjs <out.spen> [frames] [sdfPaths=0] [broken=0]` | Writes a design with many shader fills (three per frame, a still shader) and its `.glsl` files, for timing what zooming costs with lots of shader canvases: run `skia-prof.mjs` on it. `sdfPaths`: that many icon-sized paths per frame filled with a still shader that reads the outline (`@sdf`), like the chrome/steel case of 2026-11-20 (`make-shaders.mjs sdf28.spen 28 30`, then `farzoom.mjs`). `broken=1`: those paths use a shader that does not compile (`sdf-broken.glsl`), for the error-marker case. 2026-11-19, 64 frames / 192 fills: worst zoom frame 300-360 ms before, 29 ms (out) and about 55 ms (in) after |
| `fixtures/make-layout.mjs [out]` | Regenerates `fixtures/layout.pen`, the layout edge cases (justify/align, fill/fit fallbacks, absolute children, wrapping text, rotation, groups, icons, auto-width roots) |
| `farzoom.mjs <url> [renderer=full] [perf=0\|1] [zooms=0.02,0.09]` | Far zoom with every frame on screen (the "10 fps at 2%" report, 2026-11-20): at each zoom, after Skia has stopped drawing, frame times, Skia draws and draw time, DOM changes, long tasks and the Skia counters while idle, stepping the zoom and panning. `PROFILE=idle,zoom,pan` adds top self-time functions (dev server for names), `PEN_CPU_SLOW=4` a slower processor, `HIDE_LABELS=1` frame labels hidden. `PEN_PROD=1`; frame times mean little without a GPU, compare counts and long tasks |
| `skia-prof.mjs <url> [renderer=full] [perf=0\|1] [runs=2]` | Where the Skia renderer spends its time on a big file: the editor's benchmark cold and warm, with the Skia counters after each (pictures recorded, far-zoom copies made, placeholder draws, GPU memory). Use `PEN_PROD=1` and a machine with a GPU for the frame times |
| `skia-mem.mjs <url> [renderer=full] [perf=0\|1]` | What the Skia renderer holds at each step of the `memory.mjs` scenario: decoded pictures (small and larger versions), far-zoom copies, recorded pictures, Skia's GPU cache. Says what is behind the process totals `memory.mjs` gives. `PEN_PROD=1` |
| `dragbench.mjs <url> [runs] [moves]` | Frame times while dragging the last top-level frame of a big design with the mouse, and the cost of one edit on its own. Run before and after any change to dragging or to how edits find their layer. `PEN_PROD=1`; `PEN_CPU_SLOW=4` slows the page's main thread 4x to see what a weaker PC would feel (also works with `skia-prof.mjs`). 2026-11-19 on the 40,000-layer `make-big.mjs` file: 68 ms a frame before, 11.5 ms after |
| `picload.mjs <url> [perf=0\|1]` | How pictures load in the Skia renderer: time from opening until every picture is in and every frame is drawn, time until pictures are sharp after the first zoom-in, the longest frame in each, and the same zoom-in twice more (what only happens the first time is over by then). `PEN_PROD=1`; `PEN_CPU_SLOW=4`; `PEN_LINKS=1` lists the programs the graphics card had to compile during the zoom-in; `PEN_PROFILE=1` (dev server) prints where the time went. Needs a design with many large pictures (`make-big.mjs pics.spen 60 3 48 2048`). 2026-11-19: first zoom-in worst frame 183 ms before, 29-34 ms after |
| `bench.mjs <url>` | Frame times for zoom, pan and hover. Headless runs use software graphics: treat single long frames as noise |
| `memory.mjs <url> [perf=0\|1]` | Process memory without a debugger attached (a debugger inflates it). Windows only |
| `tracezoom.mjs`, `prof2.mjs`, `zoomfast.mjs` | Traces and CPU profiles during zooming |
| `panelzoom.mjs`, `precision.mjs` | Narrow checks: Ctrl+wheel over panels, coordinate precision |
| `featshot.mjs`, `svgshot.mjs`, `svgshot2x.mjs` | Screenshots to look at |
| `uishot.mjs <url> <out prefix>` | The whole interface to look at: both themes, the menus, layer search, the FPS readout, a narrow window |
| `figshot.mjs <url> <out prefix> [max]` | An imported Figma page to look at: its top-level layers and close-ups of cropped pictures. Convert with `fig-import.mjs --out` into the folder the dev server serves first |
