# Better boards

> Use when: the canvas is used for thinking rather than for a finished design — planning a feature or a game, comparing options, collecting references and research, mapping ideas, a mood board, a brief for a meeting, a roadmap or a decision that needs laying out.

## The idea

A board is a working surface that makes thinking visible: sources on one side, what you make of them in the middle, the conclusion where nobody can miss it. Its value is in the arrangement — what sits next to what, what is bigger, what is grouped — so a board is finished when someone who was not in the conversation can read it in two minutes and reach the same conclusion. It is not a poster and not an app mock-up; resist turning it into either.

## Rules

1. **Start from the question.** Write it at the top-left in one sentence ("Which monetisation model fits this game?", "What do we ship in v1?"). Everything on the board serves that question; the answer, once reached, goes right under it.
2. **Use what is already there.** Selected layers, existing notes, links and files the user pointed to come first. Go looking for more only to fill a named gap.
3. **Three zones, left to right.** Sources (references, live pages, screenshots, raw notes) → working area (groupings, comparisons, sketches) → outcome (decision, plan, next steps). People read boards the way they read pages.
4. **One idea per card.** A card holds a single fact, option or task in a few words, so it can be moved and grouped. Paragraphs go in a document, not on a board.
5. **Group by distance, label by heading.** Related cards sit close with small, even gaps; groups sit far apart. Each group gets a short heading that states the theme. Boxes around groups are optional; space does most of the work.
6. **Colour is a code, with a key.** Pick one meaning for colour (type of item, owner, status, or for/against) and show a small legend. Two or three colours; random colour is noise.
7. **Compare in a grid.** When weighing options, make a table: options as columns, the same criteria as rows, a short verdict in each cell, and the row that matters most at the top. A comparison scattered across free cards cannot be read.
8. **Mark what is known and what is guessed.** A fact carries its source; an assumption is labelled as one; an open question is its own card type. Never present an estimate as a finding.
9. **Size shows importance.** The question, the group headings and the conclusion are the largest text. Detail cards are small and uniform.
10. **End with a decision and next steps.** A recommendation with its two or three reasons, what was ruled out and why, and a short list of actions with owners if known. A board that only collects is half done.

## Board types

- **Compare options** (tools, competitors, monetisation models): a criteria grid plus one reference per option and a verdict.
- **Plan** (feature, launch, game update): goals, scope in / out, milestones on a left-to-right timeline, risks, open questions.
- **Mood / reference board**: pictures and palettes in loose clusters by theme, each cluster named, with three to five words on what to take from it.
- **Synthesis** (feedback, playtests, reviews): raw quotes as cards, clustered into themes, each theme summarised and ranked by how often it appears.
- **Brief**: who is involved, what is being decided, background in five bullets, the options, the ask.
- **Idea map**: the central theme in the middle, branches as groups, each idea a card; star the three worth pursuing.

## Sizes to start from

- Card 240 × 160 (the default note size) with 16 padding; text 14–16. Gap 16 inside a group, 96–160 between groups.
- Group heading 24–32; board question 40–56; zone titles 20 in a muted colour.
- Live page or reference frames 1280 × 800 for desktop sites, 390 × 844 for phone pages; scale the view, not the node.
- A whole board should read at a glance when zoomed to fit: aim for no more than five to seven groups.

## In Superpencil

- Cards are `note` nodes (plain remarks), `context` nodes (background the chat should keep in mind) and `prompt` nodes (instructions waiting to be done), each with `content`. They may sit at the top level of the canvas.
- A `browser` node shows a live web page on the canvas: `{ "type": "browser", "url": "https://...", "width": 1280, "height": 800 }`. Use it for references, a competitor's page, documentation or a locally running build, and put a `note` beside it saying what to look at. To keep a frozen copy of a page instead, `import_html` brings it in as layers.
- Groups are frames with `layout: "vertical"` (or a wrapping row of cards built as horizontal frames inside a vertical one), a heading text first, then the cards. Auto layout keeps gaps even when cards are added.
- Comparison grids: load `data-tables`; a small table of text cells is clearer than coloured cards.
- Pictures for a mood board are rectangles with an image fill (`mode: "cover"`); pull palettes out as small swatch rows using the file's variables or new ones.
- Each zone or topic becomes a section (`sections` (create)), which lets the user step through the board in the Sections viewer and lets you hide finished parts with `sections` (focus).
- Connect cards to designs: place the board to the left of the screens it informs, and when a decision turns into work, add a `prompt` node next to the target frame.
- Users can pin comments on the board; read them with `comments`, act, and answer with `comments` (id, text).
- Draw connectors sparingly: a `line` or a simple `path` between two frames. Position and grouping usually say enough.

## Check before you finish

- [ ] The question is at the top-left and the answer or recommendation is directly under it.
- [ ] `screenshot` of the whole board at max_size 800: zones, groups and the conclusion are identifiable without zooming.
- [ ] Every card holds one idea in a few words; no card is a paragraph.
- [ ] Colour has one meaning and a legend.
- [ ] Facts have sources; assumptions and open questions are marked.
- [ ] Options are compared on the same criteria in a grid.
- [ ] Next steps exist and are concrete.
- [ ] `lint_design` shows no overflowing card text.

## Common mistakes

- Designing a polished app or landing page about the topic instead of laying out the information.
- A wall of same-sized cards in a perfect grid with no grouping and no conclusion.
- Cards in six colours with no key.
- Long text pasted into cards until they overflow.
- Arrows everywhere, crossing each other.
- Collecting twenty references and summarising none of them.
- Presenting guesses (prices, numbers, dates) without marking them as guesses.
