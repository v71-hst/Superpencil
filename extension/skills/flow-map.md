# Better flow maps

> Use when: mapping how screens connect before or after designing them — a site map, an app's navigation structure, a user flow (sign-up, checkout, onboarding), a game's menu tree or core loop, or wiring existing screens into a clickable prototype.

## The idea

Screens are easy to design one at a time and easy to get wrong as a set: dead ends, two routes to the same place with different names, a step nobody can get back from. A flow map shows the whole structure at once — every place a user can be and every way between them — so the gaps are visible before they are built. The map is a tool for finding problems; a tidy diagram with no questions raised has probably not been looked at hard enough.

## Rules

1. **Pick the kind of map.**
   - *Structure map* (site map, menu tree): what places exist and how they nest. A tree, read top to bottom.
   - *Flow* (task flow): the steps one user takes to get one thing done, with decisions and outcomes. A path, read left to right.
   - *Loop* (game core loop, habit loop): a cycle of actions and rewards. A ring.
   Do not mix them on one diagram; make two.
2. **A flow has a start, an end and one user.** State who they are, where they begin (a notification, the home screen, an ad) and what counts as success. Each flow covers one goal.
3. **Walk the happy path first, in a straight line.** Then branch for decisions (signed in or not, has items or not), errors (payment failed, no connection) and exits (cancel, back). Branches hang below or above the main line and rejoin or end clearly.
4. **Every box is a screen or a state; every arrow is an action.** Label boxes with the screen's name, arrows with what the user did ("Tap Buy") or what the system decided ("Card declined"). An unlabelled arrow hides a decision.
5. **Use few shapes, consistently.** Rectangle for a screen, diamond or a distinct tag for a decision, a rounded pill for start and end, a dashed outline for something outside the product (email, payment provider). Show a key.
6. **Structure maps stay shallow and even.** Three levels is comfortable, four is a warning. Five to seven items per level. Name items the way users would say them, the same way everywhere.
7. **Count the steps.** Number the happy path. If a common task takes more than three to five steps, look for one to remove. Mark where a user must wait, type, or decide: those are where people give up.
8. **Check the back door.** For every screen: how did the user get here, how do they leave, what happens on back, what happens on refresh or relaunch? Dead ends and loops with no exit are the main finds of a flow review.
9. **Mapping something that exists: record, then judge.** First draw it as it is, including the awkward parts, from the real product. Only then mark problems and propose the changed version beside it.
10. **The map and the screens agree.** Names on the map match frame names in the file. When a screen is added, renamed or removed, the map changes in the same task.

## Sizes to start from

- Map boxes 200 × 80 for names only, or 240 × 160 with a one-line purpose; 64–96 between boxes along the flow, 120–160 between branches.
- Arrow lines 1.5–2 px; labels 12–13 on a small background so they stay readable over lines.
- A flow built from real screens: thumbnails 30–50% of full size, or the full frames spaced 160–240 apart with labelled arrows between.
- A structure map reads best at one page: if it needs more than about 40 boxes, split it by area.

## In Superpencil

- Draw map boxes as small frames (`layout: "vertical"`, padding 12–16) holding the name and optional purpose; make the box a component with `states` or variants for screen, decision and external, so restyling the map is one edit.
- Arrange with auto layout where the structure allows: a tree is a vertical frame of horizontal rows; a linear flow is a horizontal frame with a gap. Use `layout: "none"` and x/y only for branches and loops.
- Arrows are `line` nodes or `path` nodes with a stroke; draw an arrowhead as a short two-segment path or bring a clean arrow in once with `insert_svg` and reuse it as a component. Put each label in a small text node at the arrow's midpoint.
- When the real screens exist, the best map is the screens themselves: place the top-level frames in flow order and wire them with `link` — `{ "to": "<frame id>", "transition": "slide-left" }` on the button that leads there, `"__back"` on back and close. The user then walks the flow in Present mode, and dead ends show up immediately.
- Use transitions as part of the map's language: `slide-left` for going deeper, `slide-up` for sheets and modal tasks, `dissolve` for tab switches, `instant` for state changes on the same screen.
- Read what is wired already: `get_nodes` on a frame shows each child's `link`; `search_nodes` finds screens by name; `get_editor_state` lists the top-level frames.
- Mapping an existing site: `import_html` with its URL brings a page in as layers so you can see its real navigation and links; a `browser` node keeps the live page beside the map for reference. Record each discovered page as a box before importing more.
- One section per flow (`sections` (create), named for the goal: "Checkout", "First session"), with the map at the left of the section and its screens to the right.
- Mark problems and questions with `note` nodes placed on the map where they occur, not in a list elsewhere.

## Check before you finish

- [ ] The map states its kind, its user, its start and its success.
- [ ] Every arrow has a label; every box name matches a frame name where a frame exists.
- [ ] Each screen has a way in and a way out; no dead ends, no unlabelled loops.
- [ ] Error, empty and cancelled paths are drawn for the steps that can fail.
- [ ] The happy path is numbered and its step count is noted.
- [ ] `screenshot` of the map at max_size 800 is readable: lines do not cross where a re-arrangement would avoid it.
- [ ] If screens are wired: clicking through in Present mode reaches the end and returns, using only the design's own controls.
- [ ] Open questions are on the map as notes.

## Common mistakes

- A diagram of the happy path only, as if nothing ever fails.
- Arrows with no labels, so the action that moves the user is a guess.
- A site map organised by the company's departments instead of the visitor's tasks.
- The same destination under two names in two branches.
- A single giant map of everything, unreadable at any zoom.
- Prototype links wired forward but never back, trapping the presenter on the last screen.
- Drawing the improved flow without first recording the current one.
