# Building and releasing the app

The VS Code extension is released on its own, by hand, as before (`npm run package`, `release/superpen.vsix`).

## Build

Needed: Node, Rust (`rustup`) and the [libraries Tauri asks for](https://v2.tauri.app/start/prerequisites/) on your system.

```
npm install
npm run app:check     # Rust tests and checks; run build:app and build:mcp once before it
npm run app:build     # the page, the MCP server, then the program and its installer
```

The installers land in `app/target/release/bundle` (`nsis`, `dmg`). Each system builds only its own. Linux is
not supported since 3.2.0 (the code for it stays, but nothing builds or tests it).
The first build downloads NSIS and Microsoft's WebView2 setup into Tauri's cache folder.

The owner's copy, which can take its page from a folder (docs/APP.md), is `npm run app:mine` (`app:build` with `--features live-page`). It is never
given to others, and installing a release over it ends that.

## Version number

It is `version` in `package.json`, for the app and the extension. `app/desktop/tauri.conf.json` reads it from there; the
version in `app/Cargo.toml` is shown nowhere.

## Release

1. Raise the version in `package.json` and commit.
2. Push the tag `app-v<version>`, for example `app-v3.0.0`. `.github/workflows/app.yml` runs the tests (on Windows), builds for
   Windows and macOS (Apple and Intel chips), and puts the installers into a **draft** release. The tag must match
   `package.json`, or it stops. The workflow can also be started by hand from the Actions tab: it then makes the draft
   for the version in `package.json`, and publishing the draft creates the tag.
3. Install it once from the draft, write what is new, publish.

## The Windows installer

Tauri's own NSIS template, changed only through its settings:

| File in `app/desktop` | What it is |
|---|---|
| `installer/hooks.nsh` | colours, page texts, pictures for each display scale, file types |
| `installer/English.nsh` | the sentences of Tauri's pages |
| `installer/make-art.mjs` | draws the pictures and all icons from `media/icon.svg` and `media/mark.svg`; run it when the logo changes |
| `installer/superpencil-mime.xml` | tells Linux what .spen and .pen files are (deb only) |

It installs for one person (`%LOCALAPPDATA%\Superpencil`), without administrator rights, and brings WebView2 where it is
missing (that needs the internet). Removing the app leaves designs, version history and `~/.pen-editor` alone, so AI chats
keep an entry for Superpencil. A check box, off by default, also deletes settings, recent designs and saved shapes.

## Without signing

Nothing is signed yet, and people are warned the first time:

- **Windows (SmartScreen)**: "Windows protected your PC". More info > Run anyway. Computers with Smart App Control on refuse it.
- **macOS (Gatekeeper)**: it cannot be checked for malware. System Settings > Privacy & Security > Open Anyway. The app
  has an "ad-hoc" signature (`signingIdentity: "-"`): Apple chips run nothing without one, but it does not prove who made it.

What signing takes:

- **Windows**: a code signing certificate from a certificate authority, or a signing service such as Azure's. Set
  `bundle > windows > signCommand` (or `certificateThumbprint`) in `tauri.conf.json`. SmartScreen can keep warning until
  enough people have installed it.
- **macOS**: the paid Apple Developer Program and a "Developer ID Application" certificate. Give the build
  `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD` and `APPLE_SIGNING_IDENTITY` (it replaces the "-"), and for
  notarization `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`, as repository secrets.

## Updates

The app looks at the repository's published releases (`src/app/Updates.tsx`), every 6 hours at most, and shows a card when one is
newer and **has an installer for that computer, named as Tauri names it** (`…_x64-setup.exe`, `…_aarch64.dmg`, `…_x64.dmg`,
`…_amd64.AppImage`). The tag must be `v3.1.0` or `app-v3.1.0`; drafts and pre-releases are not offered. The same version with
another file is never offered, so a fix needs a new number.

From 3.1.1 on, on Windows, **Update now** does the rest, and nothing happens before it is pressed:

1. Rust asks GitHub again for that version's installer and downloads it into the app's local data folder (`updates`). The file
   must come from this repository's releases and have the SHA-256 that GitHub computed when it was published
   (`app/core/src/update.rs`); anything else is thrown away.
2. Every window's unsaved design is asked about, as when it is closed. Cancel ends it there.
3. The open designs are remembered (`reopen` in app.json) and the installer starts with `/P /R /UPDATE`: it shows only its
   progress and starts the app again, which opens them.

That proves the file is the one published on GitHub, not who published it: whoever can publish releases in the repository can
update everybody's app. Signing with a key of our own (`tauri-plugin-updater`) would close that; losing the key would end
updates for everyone. Macs and Linux still get a Download button: the file opens in the browser.

The real download can be tried without installing anything: `cargo test -p superpencil-core --test update -- --ignored`.

**The owner's copy** is offered what `npm run app:mine` puts into `~/.pen-editor/app-setup`, not the releases, which would replace
it with a copy that cannot take its page from a folder.
