---
name: unslop
description: Fix a screen in Superpencil that looks AI-made, generic or templated, without losing any content. Use for "unslop this", "make it not look AI", "this looks like every other app or game", or cleaning up a screen that was just generated.
---

# Unslop a screen

The method is in Superpencil itself. All tools named here are Superpencil's (the MCP server `pen-editor`).

1. `list_open_files`, then `select_file`. The screen is the one the user names, or what is selected in the editor (`selection`). When neither is clear, ask.
2. `design_skills` with names `["unslop"]`; for a game add `"game-ui"`, for Roblox `"roblox-ui"`. Follow `unslop` step by step.
3. The original stays untouched: work in a copy beside it.
4. Finish with both screens in one look (`screenshot`), and tell the user what changed and what you left alone. A screen that is already good stays as it is: say so.
