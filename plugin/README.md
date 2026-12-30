# Superpencil plugin

Lets an AI chat see and edit the design that is open in [Superpencil](https://github.com/v71-hst/Superpencil).

You need the Superpencil app (or the VS Code extension), opened at least once, and Node.js 18 or later.

## Add it

**Claude Code**

```
/plugin marketplace add v71-hst/Superpencil
/plugin install superpencil@superpencil
```

**Codex**

```
codex plugin marketplace add v71-hst/Superpencil
codex plugin add superpencil@superpencil
```

Codex runs a plugin's hook only after you have looked at it and trusted it. Without that everything works, except that your
comments are not passed along by themselves: say "do my comments".

**T3 Code**

T3 Code has no plugins of its own. It runs the Claude Code and Codex on your computer with their settings, so add the plugin
to those, as above, and start a new thread. Type `$` in T3 Code to pick one of the skills. Leave Superpencil out of
**Settings → Tools** there, or its tools are in the chat twice.

## What is in it

- **The tools.** The chat can read, change, check and export the open design.
- **Your comments.** What you send from the canvas (comments, AI Pen requests) goes along with your next message.
- **Skills**, which the chat also picks by itself:

| In Claude Code | What it does |
|---|---|
| `/superpencil:design a shop screen for …` | designs a screen, with your components and colours |
| `/superpencil:unslop` | fixes a screen that looks AI-made, in a copy beside it |
| `/superpencil:roblox` | builds a design in Roblox Studio by hand, from its exact values |
| `/superpencil:waiting` | does the comments and drawings you are waiting for |

## Plugin or "Connect" in the app?

One is enough. *Connect* in the app gives the chat the tools and your comments; the plugin adds the skills. With both, Claude Code
uses the app's connection and the plugin only brings its skills, so nothing is there twice. Codex does the same with the tools.

## When it does not work

- **The only tool is `superpencil_setup`**: Superpencil is not installed, or was never opened. Its answer says what to do.
- **The server does not start at all**: Node.js is missing. Get it from [nodejs.org](https://nodejs.org).
- **No design is found**: open one in Superpencil.

## For whoever changes this folder

The server is not in here: `launch.cjs` starts the one the app installs at `~/.pen-editor/mcp.cjs`, so plugin and app always
fit together. Claude Code reads `.claude-plugin/plugin.json` and `.mcp.json`; Codex reads `plugin.json` and `mcp.json`. Raise
`version` in both manifests with every change, or nobody gets it. Then run `node tests/plugin.mjs` and
`claude plugin validate plugin`.
