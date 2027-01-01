<p align="center">
  <img src="media/banner.png" alt="Superpencil: design UI inside VS Code, with your AI chat designing alongside you" width="100%">
</p>

# Superpencil

**Superpencil** is an app for designing UI, for Windows and macOS. Open a `.spen` file (or a pen.dev `.pen` file)
and you get a full visual editor: layers, components, auto layout, variables and themes, prototypes, vector editing,
shaders and scripts.
It also includes an MCP server, so Claude Code, Codex or any MCP agent can read your designs and edit them while you
watch.

- **Fast on big files.** The canvas is drawn on the graphics card (Skia), so a design with hundreds of screens zooms
  and pans at the screen's refresh rate.
- **Your AI chat is a second designer.** It edits in batches you can undo, takes screenshots to check its own work,
  answers comments pinned on the canvas and draws vector art stroke by stroke with **AI Pen**. No sign-in or API keys:
  it uses the chat you already have.
- **Built-in design skills.** 30 guides (layout, typography, colour, accessibility, writing, polish, review and
  more, including one against the generic "AI look") that the chat reads before it designs.
- **SVG Playground.** Notched bars, tickets, speech bubbles, ribbons, cut-corner panels: 38 shapes made of a few numbers
  that keep their corners and cut-outs at any size.
- **Textures.** 730 of them as a fill, in any colour: paper, metal and wood, stripes, icons, halftones, sunbursts, smoke,
  lightning. And 138 gradient presets, from *Legendary* to *Gold*.
- **Bring your work in.** Figma files, layers copied from Figma, web pages, HTML and SVG all import as editable layers.
- **Plain files.** `.spen` is JSON next to your code. It holds exactly what pen.dev's `.pen` holds, so both open
  directly and convert either way without losing anything.

**Contents:** [Install](#install) · [VS Code extension](#the-vs-code-extension) · [Use it with Claude or Codex](#use-it-with-claude-or-codex-optional) ·
[Features](#features) · [Big files](#big-files) · [Troubleshooting](#troubleshooting) · [What's new](#whats-new) ·
[Building from source](#building-from-source)

---

## Install

1. Download the newest app from the [releases page](https://github.com/v71-hst/Superpencil/releases):

   | Your computer | File |
   |---|---|
   | Windows 10 or 11 | `Superpencil_…_x64-setup.exe` |
   | Mac with an Apple chip | `Superpencil_…_aarch64.dmg` |
   | Mac with an Intel chip | `Superpencil_…_x64.dmg` |

2. Open it and follow the introduction: it also connects your AI chat. After that, **New project** makes a folder for the
   screens of one game, with a name and a description, and **Open project…** opens a folder you already have.

The app is not signed yet, so the first start warns you. Windows: **More info → Run anyway**. macOS: **System Settings →
Privacy & Security → Open Anyway**. To update, install the newer version over the old one; your designs are plain files
and stay where they are.

## The VS Code extension

It works as before and stays at version 2.1.3; new things are made for the app. Both can be installed on one computer and
open the same files. You need **VS Code 1.90 or newer**.

1. Download [`release/superpen.vsix`](release/superpen.vsix) from this repo (open it on GitHub → **Download raw file**).
2. In VS Code open the Extensions view (**Ctrl+Shift+X**), click the **`…`** menu at the top → **Install from VSIX…**,
   and pick the downloaded file.
   *Or* in a terminal: `code --install-extension path\to\superpen.vsix --force`
3. **Ctrl+Shift+P → Reload Window**.

It shows up in the Extensions list as **Superpencil**. Open any `.spen` or `.pen` file and it opens in the visual
editor. The Superpencil icon in the activity bar (left) lists your workspace's designs, and the pen button in the
editor title bar (top right) opens or creates one.

To update, install the newer `superpen.vsix` the same way and reload the window.

> If you also have the official pen.dev extension installed, VS Code may ask which editor to use. Right-click the
> tab → **Reopen Editor With…** to switch.

**Try the demo:** open [`examples/showcase.spen`](examples/showcase.spen) (keep the `scripts/` and `shaders/` folders
next to it; the showcase uses them). It is a guided tour: things to try, live scripts, shaders, components, file
formats and AI.

---

## Use it with Claude or Codex (optional)

**In the app:** Settings → AI chats connects Claude Code, the Claude app or Codex with one click (Node.js 18 or newer is
needed). The [plugin](plugin/README.md) does the same from inside Claude Code and Codex. **In VS Code:**

1. Install [Claude Code](https://claude.com/claude-code): the VS Code extension or the terminal version, either works.
2. In VS Code: **Ctrl+Shift+P → "Superpencil: Register MCP Server with Claude Code"** (you are also asked once on
   first start). With Node.js installed this also adds a small hook to `~/.claude/settings.json` (a `.bak` copy is
   kept) that tells Claude about AI Pen requests and comments waiting on the canvas.
3. Start a new Claude chat and ask it to work on one of your open designs.

**Using Codex?** Run **Ctrl+Shift+P → "Superpencil: Register MCP Server with Codex"**. It adds a
`[mcp_servers.pen-editor]` entry to `~/.codex/config.toml` (or `$CODEX_HOME/config.toml`), keeping a `.bak` copy of
the old file, then works the same way in a new Codex chat.

How working together goes:

- **One chat per file.** A chat picks a file and takes its **edit lock**, so several chats can each edit a different
  design at once without clobbering each other; other chats can still read it. The chat holding the lock is shown at
  the top right of the editor. Click it to take the lock away.
- **Edits you can undo.** Each batch of the chat's changes is one undo step.
- **It checks its work.** The chat can screenshot any layer, check layouts for overflow and clipping, and lint the
  design.
- **Review mode** (**…** menu in the top bar → *Review AI edits before they apply*): the chat's edits show up
  straight away but wait in a banner until you **Accept** or **Reject** them.
- **Comments** (C, or right-click a layer → *Ask Claude to change this*): write what you want on the design. Claude Code
  gets it with your next message, any chat does when you say "do my comments", and the answer appears in the thread.
  *Just a note* keeps a comment for yourself. Only comments you send from your own editor are passed on by themselves.
- **AI Pen** (Shift+P): drag a box, describe a drawing, and the chat draws it in passes while you watch each stroke.
  Put a reference image under the box and it measures the image and matches it. If the chat is idle, tell it "draw my
  AI Pen requests".
- **Videos.** Give the chat the path of a video (a screen recording of a bug, an animation you want copied, a
  reference clip) and it can look at it: Superpencil turns the video into numbered, timed frames the chat can read,
  and the chat asks for a closer look at the parts that matter. H.264 MP4 and WebM; sound is not read.
- **Sections.** On big files the chat groups frames into sections and shows only the ones it is working on.
- **Light on context.** Claude Code loads the server's tool definitions only when a chat uses them (tool search):
  about 400 tokens up front (the tool names and a short description of the server). If `ENABLE_TOOL_SEARCH` is `false` or `auto` in your Claude Code settings, all of them
  (about 5,600 tokens) load into every chat; the extension tells you when it sees that.

### Design skills

The MCP server carries 30 design skills, written for this editor. A chat loads the ones that fit before it
designs, restyles or reviews, and runs each skill's checklist before it calls the work finished. Thirteen are about craft
and apply to every design:

| Skill | What it covers |
|---|---|
| `un-ai` | Avoiding the generic machine-made look: the tells, and what to do instead |
| `interface` | What goes on a screen, flows, states (empty, loading, error), forms, dialogs |
| `layout` | Spacing scale, grouping, alignment, sizes for phone, desktop and game HUDs |
| `typography` | Type scale, weights, line height, measure, choosing fonts |
| `colors` | Neutrals, one accent, status colours, contrast, dark themes |
| `ui` | Buttons, inputs, cards, depth, icons, component states |
| `writing` | Labels, errors, empty states, realistic content |
| `transitions` | Motion: durations, easing, which transition for which navigation |
| `transitions-dev` | Motion specs for developers, with CSS and Roblox TweenService examples |
| `accessibility` | WCAG 2.2 AA: contrast, target sizes, focus, colour-blind-safe choices |
| `unslop` | Fixing a screen that already looks AI-made, step by step, on a copy: audit, direction, nine passes. Adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0) |
| `polish` | The finishing pass, in order |
| `interface-review` | A structured critique with ranked findings |

Ten are for a kind of work, and seven for a technique:

| Skill | What it covers |
|---|---|
| `landing` | Marketing, product, pricing and game store pages |
| `mobile` | Phone apps and phone-sized game menus |
| `app-screens` | Web and desktop apps, dashboards, admin tools |
| `decks` | Slides, pitch decks, talks |
| `game-ui` | HUDs, shops, inventories and menus for any engine, with sizes and spacing measured from more than 70 released games |
| `roblox-ui` | Roblox HUDs, shops, inventories, menus, built the way Studio builds them |
| `data-tables` | Tables, leaderboards, comparison grids |
| `charts` | Bars, lines, donuts, rings, stat tiles, game stat bars |
| `board` | Planning, research, comparisons and mood boards on the canvas |
| `flow-map` | Site maps, user flows, game loops, wiring prototypes |
| `kit` | Component kits: states, slots, overrides, libraries |
| `tokens` | Variables and themes: naming, dark mode, scales |
| `responsive` | Phone, tablet and desktop versions of one design |
| `vector-art` | Logos, icons, illustrations, AI Pen drawings |
| `generative` | Script nodes and shaders |
| `import-cleanup` | Turning Figma, HTML and SVG imports into clean, structured layers |
| `to-code` | Turning a design into HTML, CSS, React or Tailwind |

You do not have to do anything: the chat is told to use them. To start one yourself, the skills are also in the
chat's slash menu (in Claude Code: `/mcp__pen-editor__polish`, `/mcp__pen-editor__interface-review`, and so on), or
just say "polish this" or "review this screen".

---

## Features

**Canvas**
- Pan (scroll, Space-drag, middle mouse), zoom (Ctrl+scroll, pinch), Shift+1 fit, Shift+2 zoom to selection.
- **Smooth movement**: the wheel glides instead of jumping, for both zooming (towards the pointer) and scrolling.
  **Ctrl+Shift+scroll** is a fine zoom, **Z + drag** (or Ctrl+Space + drag) zooms continuously around where you press.
  Flick a Space-drag and the view coasts (a click catches it). Zoom to fit / selection / a layer travels there instead
  of cutting. Arrow keys pan when nothing is selected. Settings → Movement sets all of it: zoom and scroll smoothness,
  step per wheel notch, fine-zoom divider, touchpad, scroll and drag speed, momentum and how far it coasts, arrow pan
  distance, travel time, where zoom aims, and whether the plain wheel zooms. **Style → Classic (faster)** brings back
  the old instant movement for slower PCs: it draws the canvas far less often.
- Select, deep-select (Ctrl+click), move, resize, draw shapes, text, frames, notes and pen paths. Undo and redo go
  through VS Code.
- **Smart guides**: dragged layers snap to the edges and centres of their neighbours and parent, and to equal
  spacing. Hold Ctrl to move freely. Drag the pink handles between auto-layout children to change the gap.
- **Scale** (K): resize a layer together with everything in it: text, strokes, corner radii, gaps, padding and
  effects. Drag a handle, or type a percentage in the Design panel.
- **Measure**: hold Alt and hover another layer to read the distances between it and the selection.
- **Eyedropper** (I): click a layer to copy its colour, or apply it to the selection (Shift: as stroke).
- **Find & replace** (Ctrl+F) across text, layer names and variable references.
- **Copy between designs**: copy layers in one open design and paste them into another. What they depend on comes
  with them: missing colour variables are added, instances of components the other design doesn't have arrive as
  plain layers, and pictures, shaders and scripts are copied next to the other design. Pasted layers land in view.
- **Right-click menu** on the canvas and on layers: cut, copy, paste, *paste here*, duplicate, delete, **copy node
  ID**, copy name, copy as SVG, arrange, group, frame, component actions, show/hide, rename, zoom to selection.
- **Tidy up** (Ctrl+Alt+T): a neat row, column or grid from the selected layers, with one number for the space between
  them. **Make auto layout** (Shift+A) puts them in a frame that keeps them that way.
- **See it on every device** ("…" menu): the screen you are on, laid out for phones, tablets, computers and a TV side by
  side while you edit. *Real size* lays it out again for each; *Scale to fit* makes it smaller, as a UIScale would. Click
  a problem to select its layers, or a device to see it larger and add it as a screen of its own.
- **Version history** ("…" menu): a version is kept before an AI changes the design, when you save, and about every
  10 minutes while you work. See what differs, restore one, open it as a copy, or name it to keep it for good. Versions
  stay on your computer in `~/.pen-editor/history`, never in your project: all of them for a day, then one an hour for a
  week, then one a day (up to 200 versions or 200 MB per design; routine ones go first). Versions you name or save
  yourself stay until you delete them. The history of a design you deleted is cleared after a year, unless it has one of
  those. VS Code's auto save doesn't make a version each time. Your AI can list and restore versions when you ask.
- **Out of date / up to date**: when an older version of a screen sits beside the new design, mark it out of date
  (**Alt+R**) and the new one up to date (**Alt+G**), or use the right-click menu or the *Status* section of the Design
  panel. The canvas outlines it in red or green with a tag in the corner, and the layers panel shows a dot. Press the
  key again to clear it. It works from any layer inside the screen. A marker for you only: exports, Present and
  screenshots never show it. Your AI chat can read and set it too.
- **Rename many** (Ctrl+R with several layers selected): `Slot #` numbers them left to right, then down; `##` gives 01, 02
  and `{name}` keeps the old name.
- **Mixed selections**: select shapes and text together and edit fill, stroke and typography at once.

**Design system**
- **Auto layout**, **components and instances**, **variables and themes**.
- **Colours in this design**: under the colour picker, your colour variables and every colour in use. Right-click one to
  replace it across the whole design in one step, or to make it a variable.
- **Swap component** (right-click an instance, or the Design panel): turns it into another component in the same place.
  Changes inside it move to the layers of the same name in the new one, and texts by their order.
- **Slots**: mark a frame inside a component as a slot, and each instance fills it with its own content (a card's
  body, a dialog's buttons). Suggested components can be inserted with one click.
- **Libraries**: use another design file's components and variables in this one (left panel → **Libraries**). They
  stay linked to the library file.
- **Component states**: give a component states like *hover*, *pressed* or *disabled*, edit each one on the canvas,
  and pick which one an instance shows.
- **Prototypes**: link any layer to another frame with a transition. In Present mode links are clickable and
  hover/pressed states play by themselves.
- **Design lint** (**…** menu in the top bar): finds hard-coded colours that should be variables, tiny or low-contrast text,
  fractional positions, overflowing text, missing components and fonts, with one-click fixes.

**Generated and animated content**
- **Script nodes**: JavaScript files that generate layers (charts, rings, patterns). Their inputs show up as controls
  in the Design panel. Shapes menu → **Script** creates a starter file.
- **Shaders**: WebGL fills and effects (`.glsl`) with animation, mouse position, shape-aware distance fields, and the
  layer's content or backdrop as textures. Settings get sliders and colour pickers automatically.
- Editing a `.js`, `.glsl` or image file next to your design updates the canvas by itself.

**SVG Playground**
- Open it from the top bar, the shapes menu or the **…** menu; right-click a frame for *Give it a shape…*.
- Pick one of 38 shapes, then drag its handles or type numbers: round, squircle, concave, cut or stepped corners, and
  notches, bumps, bites, tabs, tails, points, slants, waves, zigzags, scallops, holes and a skew. Click a feature to add it,
  or drag it onto an edge.
- A shape is not a drawing: it stays a frame that holds children, lays them out and can fill its parent, and its corners and
  notches keep their size when it is resized. A strip under the shape shows it narrower, wider and taller.
- **Use in design** puts it on the canvas. There the same handles are on the selected layer, and its numbers in the *Shape*
  section of the design panel. Save your own shapes, copy one as SVG, path or CSS, or right-click *Turn into points* to edit
  it with the pen tool.
- Each shape is a short text in the file, such as `corners: round 18` and `top: notch(center, 84, deep 34, smooth 14)`, which
  your AI chat reads and writes too. pen.dev keeps it but draws a plain box.

**Vectors and images**
- **Pen tool** (P): click for corners, click and drag for curves. Double-click a path (or select it and press Enter)
  to edit its points: move anchors and handles, click the outline to add a point, double-click a point to switch
  between smooth and corner, Delete to remove it.
- **Gradients on the canvas**: with a gradient fill open, drag its ends, stops, centre and radius directly on the
  layer. **Mesh gradients** have a grid of colour points you can move and bend.
- **Masks**: tick *Use as mask* on a shape and it clips the layers above it in the same group.
- **Image crop**: *Crop* on an image fill, then drag the picture or the handles; *Reset crop* undoes it.
- **9-slice** (a picture fill's *Fill* menu): the corners keep their size while the edges and middle stretch, like Roblox's
  ScaleType.Slice. Drag the four lines, or let *Find for me* place them; *Size* sets how big the corners are drawn.
- **Remove background**: makes a plain or gently graded background transparent. It is built in, nothing is
  downloaded and no AI model is involved, so it is meant for icons, renders and product shots, not busy photos.
- **AI Pen** (Shift+P): described above. Select a drawing to ask for changes.
- **SVG**: paste SVG code or import an `.svg` file and it becomes editable vector shapes. Image fills can be traced
  into vectors (logo / illustration / detailed).

**Import**
- **Figma**: Shapes menu → *Import Figma file…* takes a `.fig` file (in Figma: File → Save local copy) and imports
  a page as editable layers: auto layout, text, vectors, pictures, shadows, masks and crops. Or copy layers in Figma
  and paste them here. Component instances come in as plain layers; prototype links and variables are not imported.
- **Web pages and HTML**: Shapes menu → *Import web page or HTML…* takes a web address, pasted HTML or an `.html`
  file and turns every visible element into a layer. Scripts are not run, so pages built by JavaScript may come in
  empty.

**Export**
- PNG / JPG / SVG / HTML per layer, and a slides presentation mode.
- **Export everything** ("…" menu): many layers into one folder as PNG, JPG or SVG, at several sizes at once
  (`Coin@2x.png`). It remembers the folder and your choices for each design and asks before replacing files.
- **Export to Roblox (experimental)** ("…" menu, or the *Export to Roblox…* button of a frame): a frame becomes real
  Roblox UI, with the exact sizes, colours, fonts and text heights of the design.
  - **How it behaves**: grows and shrinks with the screen, keeps its pixels, or uses fractions of the screen. Rows and
    columns stay lists (UIListLayout) or get fixed places. Corners, outlines, gradients and shadows are Roblox's own
    objects, not pictures.
  - **Per layer** (*In Roblox* in the right panel): frame, button, scrolling area, text box, Canvas group, one picture, or
    left out; which side it sticks to; its name in Studio; an uploaded image to use.
  - **Into Studio**: *Copy script* (paste it in Studio's command bar) or *Save Studio file* (`.rbxmx`). Export again after
    changing the design: only what differs is applied, and your scripts, your own objects and what you changed in Studio
    stay.
  - **Pictures**: only icons, drawings and photos have to be uploaded. The dialog saves them and remembers their ids.
  - **Copy compare script** lists what differs between the design and what is in Studio, also when it was built by hand.
  - **AI chats** read exact values instead of measuring screenshots, and compare what they built with the design. They
    only run the export itself when you ask.

---

## Big files

- **GPU canvas.** Everything on the canvas is drawn by Skia on the graphics card, shaders included (since 1.1.0 there
  is no other renderer). Without a usable graphics card it draws in software, slower but the same picture.
- **Sections.** Group top-level frames into named sections (ask your chat to "group my frames into sections"). Hide or
  show whole sections from the **Sections** tab in the left panel; hidden frames aren't drawn at all. The zoom menu
  (the percentage in the top bar) switches to the **Sections** viewer, which shows one section at a time like slides.
- **Performance mode** (in the zoom menu), for PCs with little memory or a weak GPU: pictures
  use half the resolution, shader animation runs slower, and designs in background tabs let go of their frames. It
  turns on by itself the first time on PCs with 16 GB of memory or less.
- **Frame rate.** Press **F8** for a small FPS readout at the bottom left; press it again to hide it.
- **Measure it.** Ask your chat to "run the benchmark": it times zooming and panning on your own design and reports
  the numbers.

---

## Troubleshooting

- **Something looks broken** → use the "Reload editor" button if the editor shows an error, or Ctrl+Shift+P →
  **Reload Window**. Your document is never lost.
- **Something is drawn wrong** → please open an issue with a screenshot (and the design, if you can share it).
- **Logs**: VS Code → Output panel → **Superpencil**, or the file `~/.pen-editor/logs/webview.log`. A chat can also
  read the live state with the `editor_debug` tool.
- **"claude" not found when registering MCP** → update to 1.3.1 or later, which no longer needs the `claude` command.
- **Is it safe / will antivirus mind?** The extension is plain JavaScript and WebAssembly (no `.exe` or native code).
  Its only network server listens on `127.0.0.1` (your own PC) so chats can reach the editor. It writes to
  `~/.pen-editor` and, when you register the MCP server, adds its own entry to Claude Code's or Codex's settings (a
  backup is kept). The only commands it runs are `node --version` and `claude mcp add/remove` when you register
  the MCP server. If Node.js isn't installed it starts the MCP server with VS Code's own runtime
  (`ELECTRON_RUN_AS_NODE`), which some strict corporate security tools flag; installing Node.js avoids that.

---

## What's new

### 3.3.0
- **Texture library**: 709 new textures next to the 21 there were: patterns and icons, halftones, glows and frames,
  sunbursts, splats, smoke, fire, lightning, magic circles, HUD rings and colour meshes. Choose *Texture* for a fill, then a
  shelf or search all of them by name. Set the colour, strength and size, turn it, and choose whether it repeats, fills the
  layer or fits inside. Every one is an ordinary fill: it works on shapes, text and outlines.
- **Gradient presets**: 138 of them under *Presets* in a gradient: rarities, metals, fire, water, sky, neon, buttons. One
  click, and it is a gradient like any other.
- **Your AI chat** can search both and use them.
- **Export to Roblox** uploads a texture once, in white, and tints it there, so one upload does for every colour and size.
- The small picture of a gradient in the Design panel was upside down. Fixed.
- The library is part of the app; older versions and the VS Code extension leave these textures out.

### 3.2.0
- **Out of date / up to date**: when an older version of a screen sits beside the new design, mark it out of date
  (**Alt+R**) and the new one up to date (**Alt+G**), from the right-click menu, or in the *Status* section of the Design
  panel. The canvas outlines it in red or green with a tag in its corner, and the layers panel shows a dot. Press the key
  again to clear it; it works from any layer inside the screen. Only you see it: exports, Present and screenshots leave
  it out. Your AI chat can read and set it too.

### 3.1.1
- **Update now**: when there is a new version, one button downloads it, checks it, installs it and opens Superpencil again
  with the designs you had open (Windows). Unsaved designs are asked about first, and *Not now* is always there. From 3.0.1
  or older, install this version by hand once.
- **Home**: the house at the top left, or *Home* under the file's name, goes back to your projects in the same window.
- **Fixed**: importing a web page did not work in the app on computers where a virus scanner such as Avast checks web traffic.

### 3.0.1
- **Twelve themes** for the whole app: Graphite, Black, Midnight, Forest, Cocoa and Plum are dark; Daylight, White, Cream,
  Sage, Sky and Rose are light. Choose one in Settings by its small picture. With *Like the system* you choose one of each.
- **Tells you when there is a new version**, on a small card with *Download*, *What's new* and *Not now*. Nothing is
  downloaded or installed by itself, and Settings → About turns it off. The app asks GitHub's public list of releases for
  this and sends nothing about you or your designs.
- **Fixed**: in the introduction, the paint of the Space and Ctrl keys lay below their words.

### 3.0.0
- **Superpencil is an app now**, for Windows and macOS. No VS Code needed. Each design has its own window, designs
  open with a double click, and files, version history and AI chats are shared with the extension.
- **Projects**: a folder for the screens of one game, with a name, the game it is for and a description. The start page
  shows them with a picture, how many designs are in each and when you last used it. Your AI chat reads the game and the
  description, so it knows what it is designing for.
- **A new opening**: white paint pours in and becomes the bucket, then three steps set the theme and connect your AI chat.
  With sound; *Watch the intro* plays all of it again.
- **Its own title bar** on Windows, as part of the editor's top row.
- **AI chats with one click**: Claude Code, the Claude app and Codex, in Settings. There is a plugin for Claude Code and
  Codex too.
- **Fixed**: colours and styles from some imported SVG files.
- The VS Code extension stays available at 2.1.3.

### 2.1.3
- **Outlines on text**: the design panel has an *Outline* section for text. It goes around the letters, on their edge or
  inside them, in a colour or a gradient, and shadows fall from letters and outline together. In Roblox it becomes a
  `UIStroke` on the text.
- **Dashed and dotted lines**: *Style* in the Stroke section, with the length of the dash and the gap (or a pattern such as
  6, 4, 1, 4), on boxes, single sides, shapes, circles, lines and drawn paths. Dashes in imported SVG, HTML and Figma files
  show now. Roblox has no dashed lines, so a dashed box is exported as a picture behind its contents.
- **Fixed**: both were kept in the file but never drawn.
- **Textures**: a new kind of fill, *Texture*. 21 of them: paper, brushed metal, concrete, wood, fabric, carbon fibre, leather,
  scratches, clouds, grunge, camouflage and grain; dots, lines, grid, honeycomb and contour lines; vignette, glow, sheen and
  bevel. Set the strength, size and colours. They have no seams, bands or cut-off edges at any size, look the same on the
  canvas and in PNG, SVG, HTML and Roblox, and your AI chat uses them instead of making pictures with Python.
- **Lint looks into pictures**: it names shading in visible steps, glows cut off by their box, light rims left from an old
  background, and pictures drawn much larger than they are.
- **Paste pictures**: Ctrl+V puts a copied picture, a screenshot or picture files into the selected frame or the middle of the
  view, and saves them in `images/` beside the design. You can drop picture files on the canvas too (from the file explorer,
  hold Shift while you let go, or VS Code opens the file instead).

### 2.1.2
- **SVG Playground**: make UI shapes out of a few numbers instead of drawing them. 38 to start from (notched bars, tickets,
  bubbles, tabs, ribbons, shields, sci-fi and slanted panels), handles to drag, any edge or corner changed on its own. They
  are real frames that hold content and never stretch, and they export to HTML, SVG and Roblox (corner-only shapes as one
  small 9-slice picture for every size). Your AI chat makes them with one line.
- **Unslop a screen**: say "unslop this" in a chat. It lists what looks AI-made, takes a direction from your game, and
  rebuilds the screen on a copy beside the original: what to cut, layout, spacing, words, type, colour, shape, pictures,
  states. Adapted for games from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).
- **New `game-ui` guide**: margins, gaps, row and slot sizes, text sizes and shop layouts, measured from about 115 screens of
  more than 70 released games, with the Xbox and TV reading rules. 30 design skills in all.
- **Fixed**: text with a gradient fill was drawn as a solid bar.
- **Fixed**: when an AI chat added layers with ids that were already used, its next changes could land on the old layers. It
  now gets told the new ids, and what points at them follows. Duplicating a component keeps its states and overrides.

### 2.1.1
- **Export to Roblox, made new** ("…" menu; still experimental). It builds a frame as real Roblox UI and then measures the
  result against the design, so sizes, fonts and text heights match instead of being close.
  - **You decide**: how it fits other screens, whether rows stay lists, where it goes in Studio, and per layer what it
    becomes, which side it sticks to, its name and its image (*In Roblox* in the right panel).
  - **Export again and again**: only what changed in the design is applied. Your scripts, the objects you added and the
    properties you changed in Studio stay.
  - **Pictures**: only icons, drawings and photos need uploading, one white copy per icon whatever its colours, and the
    design remembers their ids.
  - **Compare**: a script that lists every layer in another place, size, colour or font, also for a UI you built by hand.
- **Your AI chat stops guessing**: it gets every object with its exact Roblox values and a check of what it built, so it no
  longer reads the design, measures it and compares screenshots. It still only uses the export itself when you ask.

### 2.1.0
- **Version history** ("…" menu): earlier versions of your design with pictures, kept by themselves while you work and
  just before your AI changes something. Look at one, see what differs, and restore it; Ctrl+Z takes that back too.
- **See it on every device** ("…" menu): your screen on phones, tablets, computers and a TV side by side, following your
  edits, with what goes wrong on each ("2 layers go off the screen", "1 button is too small to tap").
- **Export everything** ("…" menu): tick icons, pictures, components and screens and get them all in one folder, at
  several sizes at once, including 1024 px, the largest Roblox takes.
- **Colours in this design**: the colour picker shows your colour variables, every colour already in use and the last few
  you picked. Right-click one to select what uses it, replace it everywhere, or make it a variable.
- **Tidy up** (Ctrl+Alt+T): select a messy handful of layers for a neat row, column or grid. Set the space between them
  with one number, space them evenly, or turn them into an auto layout (Shift+A).
- **9-slice pictures**: panels and buttons that stretch without squashing their corners, like Roblox's ScaleType.Slice.
  Click a picture's swatch and choose 9-slice: Superpencil finds the lines, and you can drag them.
- **Swap component**: right-click an instance to turn it into another component in the same place. Text you changed moves
  over where the new one has a match.
- **Rename many layers** (Ctrl+R with several selected): type `Slot #` for Slot 1, Slot 2, Slot 3, and see every new name
  before it happens.
- **Ask Claude to change this** (right-click a layer): write what you want right on the design. Claude gets it with your
  next message, or when you say "do my comments". "Just a note" keeps a comment to yourself.
- **Quick guide**: a one-minute look around for new users ("…" menu > Show me around).
- **Works in a narrow pane**: below 900 px one side panel shows at a time, and the top bar drops what doesn't fit into
  its "…" menu.
- **Hide the design panel for good** (its corner button, or Ctrl+Shift+\\): it stays hidden in every design until you
  show it again.
- **Easier to read**: small text is bigger, the Light theme has proper contrast, and Tab shows where you are and works
  on every button and tick box.
- **Go to anything** (Ctrl+P) has bigger rows, in groups.
- Fixed: the design panel no longer replays its opening animation on every click; Find & replace results stay inside
  their dialog; "Roblox screen" opens next to its own menu.

### 2.0.0
- **A new look, made to be easier to use and read** (the same style as SuperWire). The panels float over the canvas
  with rounded edges, the top bar is a row of pills, and Present is the one blue button.
- **Dotted canvas**: the dots move and scale with the view (Zoom menu > Background dots turns them off).
- **Every panel says where you are**: a small grey line over a big title (the file and "Layers"; "Frame, in a row" and
  the layer's name, which you can click to rename).
- **The tool you're using says its name** in the top bar (Move, Frame, Text, AI Pen…).
- **Nothing selected?** The design panel now lists what you can do next, with shortcuts: draw a screen, write text,
  ask your AI to draw it, add a Roblox screen, import, find components and colours, go to anything, every shortcut.
- **Shorter right-click menu**: the ways to copy (node ID, name, PNG, SVG, style) are in one "Copy as" submenu;
  "Select the same" and the extra paste options are submenus too.
- **Plainer words**: Line up, Look, Text, Shadow and blur, When clicked, Notes for AI, "Fit width to content".
- **Bigger text and controls**, with settings in soft groups instead of between lines.
- **Smooth, quick animations** on buttons, menus, panels and dialogs; turned off when Windows or VS Code asks for
  reduced motion.

### 1.3.1
- **Connecting to Claude Code no longer needs the `claude` command.** The Claude Code extension for VS Code doesn't
  install it, so registering stopped with a warning. Superpencil now adds itself to Claude Code's settings directly
  when the command isn't there; everything else in that file is kept, with a backup next to it.
- **Leaner MCP server**: 45 tools became 32 and their definitions shrank from about 8,800 to about 5,600 tokens (the
  how-to detail moved into `get_guide` topics: drawing, reference, video, import, sections). Merged tools keep every
  option: `sections` (list / create / update / focus / delete), `comments`, `selection`, `variables`, `asset`, `file`
  (save / release), `design_skills`, `editor_debug` (diagnose / benchmark), `lint_design` (`layout_only` replaces
  `check_layout`) and `ai_pen_requests` (`wait_seconds` replaces `ai_pen_wait`). Start a new chat after updating.
- **Camera**: zooming while dragging the canvas no longer throws the view somewhere else (there since 1.0); a flick on
  a busy design no longer flings the view far away; slow frames no longer stretch a glide.
- **Performance mode** now also covers moving around: one redraw per screen refresh while the view moves.
- **Layers panel**: hide / show works on layers inside instances, Ctrl+Shift+H hides or shows a mixed selection as a
  whole, and double-clicking the eye no longer opens rename.

### 1.3.0
- **16 new design skills** (28 in all): landing pages, mobile, app screens, decks, Roblox UI, tables, charts, boards,
  flow maps, component kits, tokens, responsive design, vector art, scripts and shaders, import clean-up, design to
  code.
- **Roblox screens**: frames at Roblox Studio's device sizes (Shapes menu → Roblox screen…, or a frame's *Roblox screen*
  field), with Roblox's 58 px top bar and each phone's notch and home bar shaded on the canvas, landscape or portrait.
- **Quick switcher** (Ctrl+P): jump to any frame, layer, component or saved view; type `>` for commands.
- **Saved views**: Ctrl+Alt+1–9 saves where you are, Alt+1–9 travels back. Kept in the design.
- **Paste in place** (Ctrl+Shift+V), **replace with clipboard**, **copy / paste style** (Ctrl+Alt+C / V), **select
  matching** (same fill, stroke, font, type, or every instance of a component) and **copy as PNG**, all in the
  right-click menu.
- **Auto-scroll**: drag a layer, a selection box or a handle to the edge of the canvas and it scrolls.
- **Smoother vectorize**: traced pictures come out as a few smooth curves with sharp corners only where the shape has
  them, instead of jagged edges with little notches (on a test icon: 173 pieces down to 26).
- **Copy between designs**: copy layers in one design and paste them into another open one; their variables, components
  (as plain layers when the other design lacks them) and files come along, and they land in view.
- **Right-click menu** on the canvas and the layers panel, including **Copy node ID**, copy name, copy as SVG and
  *Paste here*.

### 1.2.0
- **Smooth movement you can tune**: each wheel notch glides to a smaller zoom step (15% by default, was about 40% at
  once), and wheel scrolling glides too; fast scrolling adds up. Ctrl+Shift+scroll for fine zoom steps, Z + drag for
  continuous zoom, momentum when you flick a pan, zoom to fit / selection that travels instead of cutting, arrow keys
  that pan with nothing selected, and a Movement section in Settings for all of it.
- **Classic movement for slower PCs**: Settings → Movement → Style → Classic (faster) brings back the old instant
  movement, which draws the canvas far less often. Smooth is the default.
- **Smoother frames while zooming** on big designs: the editor no longer lays out the whole page again on every
  frame of a zoom or pan.
- **Videos for the AI** (`read_video`): give a chat the path of a video and it gets the clip as sheets of small
  frames, each with its number and time, so it can see what happens and when. It can then ask for one part of the
  clip, for a frame every few hundredths of a second (to follow an animation or catch a bug that flashes by), or
  for larger stills of single moments. Nothing is installed or downloaded: the editor decodes the video, so it
  reads what VS Code plays (H.264 MP4, WebM), up to 1 GB. Sound is not read.

### 1.1.0
One renderer: the GPU canvas draws everything, and the previous renderer is gone. Smoother zooming and editing, after
reports from a tester on a real graphics card:
- **No more freezes while zooming** in designs with shaders: shaders now run on the canvas's own graphics context
  (translated to Skia's shader language), so their pictures never travel back from the graphics card, and each one
  is compiled once. Shaders that can't be translated keep the previous shader engine.
- **Every frame on the GPU canvas**, including animated shaders, shader effects, shaders that read what is behind them
  or a path's outline, icons, scripts and text being edited. Without a usable graphics card it draws in software.
- **Faster edits on big boards**: each layer of a board is kept as its own drawing, so an edit redraws only the layer
  it changed (2.6 to 1.3 ms per edit on a 147-layer board; more on boards with many layers), and moving a board
  redraws nothing.
- **Smoother panning and dragging**: panning no longer re-renders the canvas, and the canvas draws at most twice per
  screen refresh.
- **New HTML and SVG export**, built from the design itself.
- Screenshots, exports, the slideshow, thumbnails and checkLayout use the GPU renderer and the layout engine.
- Fix: shader effects with `pencil:object` inputs drew black.
- Removed: the renderer switch and the `set_renderer` MCP tool.
Thanks to the tester who found the freezes and much of the list above.

### 1.0.1
Speed on big designs, after a report of stutter. Measured on generated test designs (40,000 layers; 192 shader
fills; 48 large pictures):
- **Dragging a layer is about 6 times faster** (68 ms a frame to 11.5 ms on the 40,000-layer design). Every edit used
  to re-check and re-list the whole document.
- **No more hitch on the first zoom-in** after opening a design (about 180 ms to about 30 ms): the graphics card is
  now given its work in idle moments right after opening.
- **Shader fills**: still ones are drawn by the GPU canvas like everything else, so a frame with a shader fill no
  longer falls back to the slow path, and zooming a design full of them no longer has frames of 300 ms.
- **Pictures** are decoded once, at the size needed, off the editor's own thread.
- **Performance mode** no longer does more work than normal mode while zooming.
- Fix: the first measurement or screenshot of a picture layer could come out blank.
- Fix: remove background refused a small subject on a large plain background.
Thanks to the user who reported the stutter and pointed at several of the causes.

### 1.0.0
- **Design skills**: twelve built-in guides the chat reads before designing (see
  [Design skills](#design-skills)), including `un-ai`, against the generic machine-made look.
- **Figma import**: `.fig` files and layers copied from Figma.
- **HTML import**: a web address, pasted HTML or an `.html` file becomes editable layers.
- **Pen tool**: draw curves, and edit a path's points afterwards.
- **Gradients edited on the canvas**, and real **mesh gradients**.
- **Scale tool** (K) scales text, strokes, radii and effects with the layer.
- **Measurements**: Alt + hover shows distances between layers.
- **Libraries**: use another design file's components and variables.
- **Component slots**.
- **Masks**, **image crop** and built-in **remove background**.
- New MCP tools: `list_design_skills`, `get_design_skill`, `import_figma`, `import_html`, `remove_background`, and a
  `scale` operation in `apply_operations`.

### 0.4.0
- **New canvas renderer, much faster on big designs.** Frames are drawn on the graphics card with Skia (the graphics
  engine Chrome uses). On a 319-frame design with every section shown, zooming in used to stall for up to 0.8 s; it
  now stays around 20 ms a frame, and zooming out and panning run at the screen's refresh rate.
- **Less memory.** The same design takes about 100–250 MB less while you work in it. Pictures load small first and
  sharpen a moment after you zoom in on them.
- Selecting, deep-select, text editing, AI Pen, screenshots and exports work as before.
- **Redesigned interface.** One slim top bar holds the tools, the zoom menu and Present; the layers and design
  panels are attached to the window edges; colours are neutral with a single blue accent. Less-used tools (notes,
  variables, find & replace, lint, review mode, shortcuts, settings) are under the **…** button, and performance
  mode and the Sections viewer are in the zoom menu.
- **F8** shows a small frame-rate (FPS) readout at the bottom left.
- New MCP tools: `benchmark` (times zooming and panning on your own design) and `set_renderer` (switches between the
  new renderer and the previous one).
- New banner and icon, and this README was rewritten.

### 0.3.1
- **Fix: frames going invisible when zoomed far out** after a graphics hiccup.
- Designs in background tabs let go of their frames after five minutes (20 seconds in performance mode) and load them
  again when shown.

### 0.3.0
- **AI Pen** (Shift+P), with a hook so drawing requests are never missed, and `ai_pen_requests` with `wait_seconds` for chats that keep
  drawing as you ask.
- **Remaking a reference 1:1**: `analyze_image` measures a reference image exactly; `compare_to_reference` scores a
  drawing against it. `check_drawing` finds stroke ends that stop just off the line they meet.
- **Sharp vector art when zoomed in**, **pictures that no longer bog down zooming**, smoother zooming out.
- **Performance mode**.
- Fixes: screenshots of background tabs no longer hang; vertical and horizontal lines in imported SVGs no longer
  disappear.

### 0.2.1
- **Sections** and the **Sections viewer**, with MCP tools so a chat keeps big files light.
- Image-heavy files: zoomed-out snapshots appear about 3× faster; web images no longer vanish below 33% zoom.

### 0.2.0
- **Eyedropper** (I), **`.spen` files** with **Save a Copy as .pen / .spen**, a new showcase, **Codex support**.
- New name and icon: the extension is called **Superpencil** (it was "Pen Editor (Remake)").
- A **Designs** list in the activity bar.

---

## Building from source

Needs Node.js 18+.

```
npm install
npm run app:build      # the app and its installer; needs Rust, see docs/RELEASE_APP.md
npm run package        # the VS Code extension: builds and writes release/superpen.vsix
npm start [folder]     # optional: run the editor in a browser against a folder of .spen/.pen files (defaults to ./examples)
```

Set `PEN_PROD=1` before `npm start` to serve the production build instead of the dev server (useful for measuring
performance, since React's dev mode is much slower).

Project layout:

- `src/` – the editor (React). `model/` file format, variables, operations and SVG import; `skia/` the GPU renderer;
  `layout/` the layout engine it uses; `render/` paint helpers, the WebGL shader engine (fallback) and scripts;
  `export/` HTML and SVG export; `editor/` state, file
  sync and the agent handler; `import/` Figma and HTML import; `ui/` panels.
- `app/` – the app's Rust side: `core/` (files, history, projects, the bridge for AI chats) and `desktop/` (windows, Tauri).
  `src/app/` is what only the app has: start page, introduction, settings. See [APP.md](docs/APP.md).
- `extension/` – the VS Code extension (custom editor, per-window MCP bridge with locking), the MCP server, and
  `skills/`, the design skills as Markdown.
- `tests/` – browser-driven test suites and measuring scripts ([tests/README.md](tests/README.md)).
- `docs/` – [SKIA_REWORK.md](docs/SKIA_REWORK.md), the plan and log of the renderer rework.
- `examples/` – the demo design with its scripts and shaders.
- `media/` – icons, and `banner.spen`, the banner's source (made in Superpencil).
