---
name: waiting
description: Do what the user is waiting for on the Superpencil canvas - the comments pinned on layers and the AI Pen drawing requests. Use for "do my comments", "check my comments", "draw what I asked for on the canvas", or to keep listening for new ones.
---

# Comments and AI Pen requests

All tools named here are Superpencil's (the MCP server `pen-editor`).

1. `list_open_files`. `ai_pen_requests` has the drawings the user asked for in every open design. `select_file` a design, then `comments` lists its open threads.
2. **A comment** is a request about the layer it is pinned on. Look at that layer (`get_nodes`, `screenshot`), change it with `apply_operations`, look again, then answer with `comments` (`id`, and one line on what changed). A question gets an answer, not a change. Resolve it only when the user wants that.
3. **An AI Pen request**: read `get_guide` topic `drawing` once, then draw with `ai_pen_draw` in passes, big shapes first, with a `screenshot` between passes and `check_drawing` before the last one.
4. Unclear, or two comments disagree: ask in the comment and go on with the rest.

When the user wants you to keep listening, call `comments` or `ai_pen_requests` with `wait_seconds` again and again until they say stop.
