---
name: design
description: Design a screen or a component in Superpencil from a description, a picture or existing code. Use when the user wants a new UI, screen, menu, HUD, page or component designed or mocked up in Superpencil or in a .spen or .pen file.
---

# Design a screen

What to design is in the user's message. All tools named here are Superpencil's (the MCP server `pen-editor`).

1. **Open the design.** `list_open_files`, then `select_file`. No design is open: ask the user to open or make one in Superpencil. Another chat is editing it: ask before taking over.
2. **Learn the tools.** `get_guide` once in this chat. `design_skills` without names shows which design skills there are; load the ones that fit: always `un-ai` and `layout`, then what the screen is (`game-ui`, `roblox-ui`, `app-screens`, `landing`, `mobile`, ...).
3. **Look at what is there.** `get_tree`, `list_components` and `variables`, and a `screenshot` of a screen that belongs with the new one. Use its components, colours and type before making new ones.
4. **Say the plan** in two or three lines: what the player or user does here, what gets the attention, where the main things go. Ask only when a wrong guess would waste the work. Never make up prices, names or numbers that look real; mark stand-ins.
5. **Build it** with `apply_operations`: one new frame in free space beside the others, sensible layer names, auto layout where things line up. Leave the user's own frames as they are.
6. **Check it.** `screenshot`, look at it critically, fix, look again. Then `lint_design`. For a phone or Roblox screen look at a small size too.

At the end say what was made (the frame's name) and what is a stand-in, in a few lines.
