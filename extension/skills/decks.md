# Better decks

> Use when: designing presentation slides — a pitch deck, a talk, a product update, a game pitch for a publisher, a report meant to be shown on a screen and talked over.

## The idea

A slide is a billboard, not a document. The audience has a few seconds to take it in while also listening, so each slide makes one point, large, and the speaker supplies the rest. The deck as a whole is a story with a beginning, a turn and an ask; if the titles alone do not tell that story, more design will not save it.

## Rules

1. **Write the story as titles first.** One sentence per slide, each a full claim ("Retention doubled after the tutorial rewrite"), not a topic ("Retention"). Read them in order: that is the talk. Only then design.
2. **One idea per slide.** If a slide has an "and" in its title, split it. More slides at a faster pace beat fewer crowded ones.
3. **Big type.** Titles 56–80, body 28–40, nothing under 24 on a 1920 × 1080 slide. If the text does not fit at that size, there is too much text.
4. **Few words.** Aim for under 30 words on a slide, and no paragraphs. Three bullets at most, and prefer no bullets: a picture with a caption, a number with a label, two columns that compare.
5. **A small set of layouts, used consistently.** Title slide, section divider, statement (one sentence), picture with caption, big number, comparison (two or three columns), chart, quote, closing ask. Six to nine layouts cover almost every deck.
6. **Fixed anchors.** The title starts at the same position on every content slide; margins are the same on all four sides everywhere (80–120). Small recurring items (page number, section name) sit in the same corner, quietly.
7. **One chart, one message.** A chart slide's title says what the chart shows. Remove gridlines, legends and series that do not serve that message; highlight the one that does with the accent colour and grey the rest.
8. **Pictures fill or they frame.** Either a full-bleed image with text over a calm area (or a scrim), or a deliberately framed image beside text. Small pictures floating in the middle look accidental.
9. **Contrast for a projector.** Strong light-on-dark or dark-on-light; thin light-grey text vanishes in a bright room. One accent colour, used only for the thing to look at.
10. **Pace the deck.** Break runs of similar slides with a divider, a full-bleed picture or a single-number slide. End on the ask, not on "Thank you" or "Questions?".

## Sizes to start from

- 1920 × 1080 (16:9). Margins 96 left and right, 80 top and bottom. A 12-column grid with 24 gutters inside the margins.
- Title 64 / weight 600–700; body 32; captions and footers 20–24.
- A typical investor pitch: problem, why now, product, how it works, traction, market, business model, competition, team, ask. Ten to fourteen slides.
- A game pitch: the hook in one line, core loop, what is new, audience and comparable titles, art direction, progress so far, plan and budget, team, ask.

## In Superpencil

- Each slide is a top-level frame 1920 × 1080 with `clip: true`, laid out left to right in order with 80–120 between them. Name them `01 Title`, `02 Problem` … so the layers panel reads as the outline.
- Make each layout a component: a frame with the fixed title position, the footer, and one or two `slot` frames for content. A slide is an instance with its title overridden and the slot filled; changing the master changes the deck.
- Colours and the type scale are variables. A deck that needs a light and a dark version uses a themed variable set and `theme` on the slide frames.
- Charts: load `charts`; a chart that should stay live as numbers change can be a `script` node with the values as inputs.
- Pictures are image fills with `mode: "cover"`; add a gradient or solid scrim rectangle between picture and text when the text sits on top.
- Link each slide to the next with `link` (`dissolve` or `instant`) on a full-size transparent rectangle placed last in the slide, or just present in order; the user runs the deck in Present mode.
- Put slides in sections by chapter (`sections` (create)) for long decks. Export with `export_node` as PNG at scale 1 or 2 for sharing; one call per slide.
- Speaker notes: a `note` node placed beside the slide (outside the frame), not on it.

## Check before you finish

- [ ] The slide names, read in order, tell the story as full sentences.
- [ ] `screenshot` every slide at max_size 400: the point is readable at thumbnail size.
- [ ] No text under 24; no slide over about 30 words unless it is deliberately a reference slide.
- [ ] Titles start at the same x and y on every content slide (compare with `get_nodes`).
- [ ] One accent colour, used for emphasis only.
- [ ] Every chart has a title that states its message and no more than the series needed.
- [ ] The last slide is the ask or the next step.
- [ ] `lint_design` reports no overflow, including on slides with long titles.

## Common mistakes

- Slides that are the speaker's notes: full sentences in bullet lists, read aloud to the room.
- A different layout invented for every slide, so nothing lines up when flipping through.
- Title, subtitle, three bullets and a small picture on every single slide.
- Screenshots too small to read, with the important part not enlarged or marked.
- Charts pasted with default colours, a legend, gridlines and six series.
- Logos, page numbers and footers large enough to compete with the content.
- Decorative gradients and glows standing in for a point.
