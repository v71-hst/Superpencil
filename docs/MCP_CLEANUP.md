# MCP tool cleanup: plan

Goal: the Superpencil MCP server should cost almost nothing in a chat until its tools are used.

## Measured (dist/mcp.cjs, 1.3.0, tools/list over stdio)

| | Characters | ~Tokens |
|---|---|---|
| Server instructions | 649 | 180 |
| 45 tool names | 616 | 170 (more with the `mcp__pen-editor__` prefix) |
| Descriptions | 14,855 | 4,100 |
| Input schemas | 12,633 | 3,500 |
| **All tool definitions** | **31,823** | **~8,800** |

Biggest: ai_pen_draw 2,632 · analyze_image 2,458 · read_video 2,196 · import_html 1,178 · import_figma 1,113 ·
check_drawing 1,103 · remove_background 1,044. The top 7 tools are a third of the total.

## Why the tools load every time

Current Claude Code defers MCP tool definitions by default (tool search): only the instructions and the tool names
load at the start (~500 tokens here), and a tool's definition loads when Claude searches for it. All ~8,800 tokens
load upfront instead when any of these hold (code.claude.com/docs/en/mcp, "Scale with MCP tool search"):

- `ENABLE_TOOL_SEARCH=false`, or `auto` / `auto:N` while the tools are under that share of the context (10% for
  `auto`: our 8,800 tokens are under it, so `auto` loads them all)
- `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` is set, or the ToolSearch tool is denied
- a model older than Opus 4 / Sonnet 4 / Haiku 4.5, Microsoft Foundry on Azure, a gateway that drops `defer_loading`
- `"alwaysLoad": true` on the server entry
- another client than Claude Code (Codex and others load every tool)

**Step 0 (user, 1 minute):** run `/context` in a chat. Superpencil tools marked "(deferred)" or "(loaded on-demand)"
mean tool search works and the cost is already ~500 tokens; listed with their sizes means one of the cases above.

## Plan

1. **Extension check (no behaviour change).** On registering the server, read `~/.claude/settings.json` (and the
   environment) for `ENABLE_TOOL_SEARCH` = `false`/`auto*` or `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS`, and say once
   that Superpencil's tools will load in every chat, and how to change it. Never edit those settings ourselves.
2. **Shorter descriptions, keywords first** (target ~14,900 -> ~5,000 characters). Tool search matches the start of
   a description, so each starts with what the tool does in plain words (`Screenshot a node or the canvas...`).
   Long how-to text (ai_pen_draw's drawing passes, analyze_image / read_video options, import caveats) moves into
   `get_guide` topics, which load only when asked for. No tool loses an option.
3. **Smaller schemas** (target ~12,600 -> ~7,000). Parameter descriptions become one short clause; defaults and
   ranges stay. read_video, analyze_image and ai_pen_draw carry most of it.
4. **Fewer tools** (45 -> 30): fewer names upfront and fewer near-identical choices for Claude. Each merge keeps
   every option, as an `action` parameter:
   - `sections` (create / update / delete / list / focus) — 5 tools to 1
   - `comments` (get / reply), `selection` (get / set), `asset` (read / write), `file` (save / release),
     `ai_pen` (requests / wait), `editor_debug` (state / diagnose / benchmark)
   This renames tools that skills, the guide and docs refer to (about 60 mentions across 18 files), so it ships
   with those updated and a note in the release; old names could answer for one version with a pointer.
5. **Measure before / after** with the same tools/list script, and run aipen.mjs, drawcheck.mjs, imagetools.mjs,
   video.mjs (they call the tools).

Expected: ~8,800 -> ~3,500 tokens when tools load upfront; ~500 -> ~350 when deferred.
Steps 1-3 change no tool names and are safe to do first; step 4 changes the tool API.

## Done (same measuring script)

| | Before | After |
|---|---|---|
| Tools | 45 | 32 |
| Server instructions | 649 | 448 |
| Tool names | 616 | 402 |
| Descriptions | 14,855 | 7,211 |
| Input schemas | 12,633 | 9,785 |
| **All tool definitions** | **31,823 (~8,800 tokens)** | **20,057 (~5,600 tokens)** |

- Deferred (tool search on, the normal case): names + instructions, ~1,265 -> ~850 characters, plus Claude Code's
  `mcp__pen-editor__` prefix per name (45 -> 32 of them): about 560 -> 400 tokens.
- Loaded upfront: ~8,800 -> ~5,600 tokens (-37%). Short of the ~3,500 estimate: the schemas keep every option, and the
  SDK adds a `$schema` line to each (~50 characters); removing it would mean patching SDK internals.
- The how-to text left the descriptions for `get_guide` topics: drawing, reference, video, import, sections.
- Merged: sections (5 to 1), comments, selection, variables, asset, file (save / release), design_skills,
  editor_debug (diagnose / benchmark), lint_design (layout_only = the old check_layout), ai_pen_requests
  (wait_seconds = the old ai_pen_wait). Every option of the old tools is kept.
- The extension warns once on registering when ENABLE_TOOL_SEARCH (false / auto) or
  CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS makes all tools load in every chat. It never edits those settings.
- Tests: tests/mcpcalls.mjs (new, 28 PASS: each merged tool reaches the right editor call, the edit lock only when
  writing), tests/skills.mjs 12 PASS (every tool a skill names exists).
