# The Superpencil app

Decided by the owner on 2026-12-30: **the app is the product now.** The VS Code extension stays as a finished release:
nothing of it is removed, it must keep building and working, but new things are made for the app. Branch: `standalone-app`.

## Shape

```
app/core      Rust library, no window code, tested with `cargo test`: files, version history, bridge for AI chats, connecting them
app/desktop   Rust program (Tauri 2.13): windows, dialogs, clipboard, file watching. Answers the editor's messages with app/core
app.html      the app's page: loading screen in plain HTML/CSS, then src/app/main.tsx
src/app/      what only the app has: start page, onboarding, settings, the connection to Rust (hostApi.ts)
src/          the editor, shared with the extension
dist/app      the built page (vite.app.config.ts); dist/webview stays the extension's (vite.config.ts, index.html)
```

One window per design. A window without a design shows the start page; opening a design there uses that window.
AI chats find the app the way they find VS Code windows: it writes `~/.pen-editor/bridges/<pid>-<hex>.json` and answers the
same requests as `extension/bridge.ts`. `extension/mcp.ts` (Node) stays the MCP server; the app installs it as
`~/.pen-editor/mcp.cjs`. Version history is the same folder and format as the extension's (`~/.pen-editor/history`).

## Messages between the page and Rust

The page acts as it does in VS Code: `src/editor/host.ts` posts and receives the same objects. Only the way there differs:
Tauri commands `host_connect { channel }` (a `Channel`; everything Rust says arrives there and is handed to the window as a
`message` event) and `host_message { m }` (one at a time, in order). In `host.ts`: `hosted` = there is a host (what
`inVsCode` used to mean almost everywhere), `inApp` = it is the app, `inVsCode` = it is VS Code.

Same as the extension (see `extension/extension.ts` for each one's exact fields and answers): ready, edit, history, save,
saveAs, saveCopy, download, saveFiles, writeFile, exportFolder, fetchPage, styleClipboard, clipboardImage, clipboardWrite,
clipboardRead, clipboardPictures, copyAssets, mediaChunk, listDesigns, notify, log, reload, mcpResult, revokeLock.
From Rust: load, update, saved, theme, locks, assetsChanged, mcp, response.

Only in the app. Requests (`request(type, payload)`, answered with `response`; a failure is `{ error }`):

| Request | Payload | Answer |
|---|---|---|
| `appState` | | `AppState` below |
| `openDesign` | `{ path? }` | without a path: the system dialog. `{ ok: true }`, `{ cancelled: true }` or `{ error }` |
| `newDesign` | `{ text?, name?, dir? }` | asks where to put it (save dialog, in `dir` if given), writes `text` (default an empty design), opens it; answers as above |
| `newProject` | `{ name, game, description, at? }` | makes a folder in `at` (default `projectsFolder`) with a `superpencil.json`; `ProjectPage` |
| `openProject` | `{ path? }` | any folder; without a path: the system dialog. `ProjectPage` or `{ cancelled: true }`; puts it first in the list |
| `project` | `{ path }` | `ProjectPage`, and nothing changes |
| `saveProject` | `{ path, name, game, description }` | `true` |
| `forgetProject`, `revealProject` | `{ path }` | `true` |
| `pickFolder` | `{ at }` | `{ path }` or `{ cancelled: true }` |
| `openStart` | | `true`; the start page, in a window of its own unless there is one (the page does not use it since 3.1.1) |
| `goHome` | | the design in this window is closed (unsaved changes are asked about) and the page loads again as the start page; `{ ok: true }` or `{ cancelled: true }`. Which project: localStorage `pen.showProject` |
| `update` | `{ version }` | "Update now", see docs/RELEASE_APP.md. The app exits; `{ cancelled: true }` when a design was kept open |
| `ownUpdate` | | the owner's copy: `{ version }` of the installer in `~/.pen-editor/app-setup` if it is newer, else `null` |
| `forgetRecent` | `{ path }` | `true` |
| `recentPicture` | `{ path }` | a `data:` picture of that design (from its version history) or `null` |
| `sounds` | `{ have: { name: stamp } }` | `{ name: { stamp, data? } }`: the files in `~/.pen-editor/sounds`; `data` (base64) only for a stamp the page does not have |
| `connect` | `{ to: 'claude-code' \| 'claude-desktop' \| 'codex' }` | `{ ok: true, message }` or `{ error }` |
| `setSetting` | `{ key, value }` | `true`; kept in `AppState.settings` (JSON values, set by the page, Rust only stores them) |

`Project = { path, name, game, description, t, exists, count, newest }`, `newest` like one of `recents` or `null`; `ProjectPage` also
has `designs`, a list like `recents`, the newest first.

`AppState = { version, page, projects: Project[], projectsFolder, platform: 'windows'|'macos'|'linux', memoryGb, recents: { path, name, dir, t, exists }[],
settings: Record<string, any>, chats: { node: boolean, claudeCode: 'connected'|'available'|'missing', claudeDesktop: same,
codex: same } }`. `settings.onboarded === true` once the onboarding was finished or skipped.

Posts: `revealDesign` (show the file in Explorer/Finder), `openExternal { url }` (https only), `flushed { id }`.
From Rust: `start { state: AppState }` (this window has no design: show the start page), `flush { id }` (send unsent edits,
then post `flushed` with the id; asked before closing), `notice { text }` (a toast), `updating { step: { done } | null }` (0 to 1; to every window), `moved { fileName, baseUri }` (Save As:
the design is another file now). `load` also has `path` (the full path, for the tooltip).

Undo: in VS Code Ctrl+Z belongs to VS Code; in the app the editor's own undo works, as in the browser build.
Pictures beside a design are served by Rust under `baseUri` (scheme `design`).

## Projects

A project is a folder. `superpencil.json` in it says `name`, `game` and `description` (other keys are kept), so it travels with
the designs; a folder without that file can be opened as a project too, and the file is written once something is said about
it. `app/core/src/projects.rs` does all of it. Opening a design puts its project first in the list. `get_editor_state` tells AI
chats the project's name, game and description (`projectNote` in `src/editor/agent.ts`). On the start page Ctrl+N is a new
project, inside a project a new design.

## The page from a folder (the owner's copy)

`tauri build --features live-page` makes a program that takes its page from `~/.pen-editor/app-page` when the one there is newer
than the program itself. `npm run app:page` builds the page and puts it there; start pages show it when the app comes to the
front, open designs once they are opened again. So a change in `src/` or `app.html` needs no installer; one in `app/` or the MCP
server does. `-- --back` goes one build back, `-- --off` to the page inside the program. Settings > About says when the page is
from the folder. A page that needs something new of Rust: raise `HOST` in `app/core/src/live_page.rs`.
**Never put this feature into what others get**: the program runs whatever lies in that folder. The workflow builds without it.

## Sounds

The opening's sounds are made by `src/app/sounds/make.mjs` (no samples; needs ffmpeg) and played by `src/app/sound.ts`. **To
change a sound in an app that is already installed, put a file of the same name into `~/.pen-editor/sounds`** (`pour.mp3`; also
wav, flac, ogg, m4a): it is played from the next time the window comes to the front or the intro is watched. Taking the file
away brings the app's own back. Names: pour, splat, gather, name, drip, pop, start (film); tap, step, flood, drain, reach, land,
fill, full, release (introduction). `node src/app/sounds/make.mjs ~/.pen-editor/sounds splat land` makes those two and puts them
there. The files carry their own loudness; the app plays them as they are.

## The window's own title bar (Windows)

There is none of the system (`decorations(false)` in `app.rs`). `src/app/frame.ts` puts three buttons in the top right corner
above everything and marks what moves the window with `data-tauri-drag-region`. Only the top 10 px
(`.win-edge`) may lie over the page: `App.tsx` is one layer at level 0, so anything higher put on `body` covers the top row's buttons.
Pages mark their own free space (`.win-strip`, `.tb-space`). `html[data-frame]` is set where this is so; the
start page, the introduction and the editor's top row then keep `--win-w` free on the right. macOS and Linux keep the system's.
Windows' snap menu does not open from the maximize button any more; Win+Z, Win+arrows and dragging to an edge work.

## Rules for everyone working on this

- **Never start a browser, Edge, WebView2 or the app itself on this PC**, and no `tauri dev`: test launches locked the owner's
  Windows account before. `cargo test`, `cargo check`, `tsc`, node and jsdom tests are fine.
- Never open or change the owner's real designs, `~/.claude.json`, `~/.claude`, `~/.codex`, `~/.pen-editor` or Claude's
  settings in a test: use temp folders. Functions take the folder or file as an argument for that reason.
- No `git` commands that change anything; no push. The main session commits.
- Keep the extension building: `npx tsc --noEmit` and the node tests in `tests/` stay green.
- Look: sleek, minimal, straight to the point. Neutral greys, one blue accent (`src/styles.css` variables). No sparkle icons, no
  coloured badges, no gradients in the chrome, no filler text. The opening (film, introduction, start page) follows row E of
  `docs/ui-redesign.spen`: glass panels, big titles, white paint for what is chosen or done, one blue button per screen.
- Plain words in anything the user reads.

## Themes (looks)

The theme is dark or light (`settings.theme`, `html.dark` / `html.light`); each has six looks (`settings.looks`: `{ dark, light }`,
`html[data-look]`). `src/app/looks.ts` lists them, `src/app/looks.css` has their colours, `app.html` repeats the page colour for the
loading screen, and theme.js sets the look before anything is drawn (from `pen.looks` in localStorage). `src/App.tsx` sets it
afterwards. The extension has none: there the theme is VS Code's. `class="look" data-look="…"` gives a part of the page its own
look; the introduction uses that, because its paint is made for the first look of each theme. Selections stay blue in all of
them. To add one: an entry, a rule and a line, then `node tests/looks.mjs`.
