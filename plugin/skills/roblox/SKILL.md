---
name: roblox
description: Build a Superpencil design in Roblox Studio by hand from its exact values, and check the result against the design. Use when a screen from Superpencil (.spen or .pen) should become Roblox UI, or when UI in Studio should match the design again.
---

# Build a design in Roblox

`export_roblox` and the other tools named here are Superpencil's (the MCP server `pen-editor`). Changes in Studio need the Roblox Studio MCP server. Without it, write the code for the user instead.

**You build it yourself, from the sheet.** The actions `build` and `file` make the whole UI by machine. They are experimental: use them only when the user asks for the export itself, never because it is quicker. `plan`, `sheet`, `pictures` and `check` are always fine.

1. `list_open_files`, `select_file`, then `get_guide` with topic `roblox`.
2. `screenshot` of the frame, so you know what it should look like.
3. `export_roblox` with action `plan`: what each part becomes, which pictures it needs, and what cannot be carried over. Tell the user about the last one before building.
4. Look at how the game makes its UI now (folders, naming, modules, a framework such as React or Fusion) and build it that way.
5. `pictures` saves what has to be uploaded. Uploading puts things on the user's Roblox account: ask first. Give the ids back with `uploaded`, so they are kept in the design.
6. `sheet` has every object with its values. Use them as they are; do not measure from a screenshot. A text's TextSize is not the design's font size: the sheet has the converted number.
7. Build, then run the code from `check` in Studio and fix what it lists. Look at it on a phone size as well.

Never overwrite UI that is already in the game without asking.
