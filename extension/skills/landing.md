# Better landing pages

> Use when: designing a marketing page, product page, launch page, pricing page or a game's store / promo page — any single page whose job is to get one visitor to take one action.

## The idea

A landing page is an argument, not a brochure. A stranger arrives with a question ("what is this, and is it for me?"), and each section either answers the next question in their head or loses them. So the page is planned as a sequence of claims with proof, in the order a sceptical person would ask for them, and it is finished when someone who reads only the headings and looks at the pictures could still explain the product.

## Rules

1. **One page, one action.** Decide the action before anything else (sign up, buy, join, play, download). It appears in the header, in the hero and at the end, with the same words each time. A second action is allowed only if it is clearly quieter ("See how it works").
2. **Write the outline first.** Before any frame exists, list the sections as one-line claims: what it is, who it is for, the main thing it does, proof it works, what it costs, the ask. If a section has no claim, it has no place.
3. **The hero answers three things without scrolling:** what this is, why this visitor should care, what to do next. One headline (under ~10 words), one supporting sentence, one button, one picture of the real thing. Not a slogan that would fit any company.
4. **Show the product.** A real screen, a real item, real gameplay. Abstract blobs, stock handshakes and floating 3D shapes say nothing. If the product does not exist yet, design the one screen that matters and use that.
5. **Each section gets its own shape.** If three sections in a row are "heading, three cards with icons", the page reads as a template. Vary on purpose: a wide picture with a caption, a two-column split, a single large quote, a numbered sequence, a dense comparison table.
6. **Proof is specific.** A number with a unit, a named customer, a quote with a name and role, a before/after. "Trusted by thousands" and five gold stars with no source are noise. If there is no proof yet, leave the section out rather than inventing it.
7. **Headings carry the story.** Read only the headings top to bottom: they should make sense as a paragraph. "Features", "Why us", "Testimonials" are labels, not claims; say the claim instead.
8. **Rhythm comes from contrast between sections,** not from decoration. Alternate dense and airy, picture-led and text-led, and use one change of background (not five) to mark the page's turning point.
9. **Pricing is a decision aid.** Two to four plans, the differences listed as what the buyer gets, one plan marked as the usual choice, the price large, the billing period next to it.
10. **End with the ask, then stop.** The last section repeats the action with the strongest reason. The footer is small and useful: a few links, legal, contact.

## Sizes to start from

- Desktop frame 1440 wide; content capped at 1200; text columns no wider than ~640. The page is as tall as it needs to be: one tall frame, not a frame per section.
- Section padding 96–128 top and bottom on desktop, 56–72 on phone. Hero headline 56–72 on desktop, 36–44 on phone.
- Header 64–72 tall. Buttons 44–52 tall.
- Design the phone version (390 wide) as its own frame once the desktop page is settled; load `responsive` for that.

## In Superpencil

- One top-level frame per page, `layout: "vertical"`, fixed width, height `"fit_content"`, `clip: true`. Each section is a child frame with width `"fill_container"` and its own padding; inside it, one content frame capped at the content width.
- Build the header, button, plan card and footer once as components (`reusable: true`) and instantiate them. Read `list_components` and `get_variables` first: a file that already has a button has your button.
- Colours, the type scale and the section spacing go in variables with `set_variables`, so a restyle is one edit.
- Real pictures are image fills (`mode: "cover"`) on a rectangle or frame; crop with the fill's `transform` instead of distorting. A product screen designed elsewhere in the file can be shown by instantiating it, or by exporting it with `export_node` and using the PNG as a fill.
- A custom mark or illustration: `insert_svg` or AI Pen, never a pile of hand-placed rectangles. Standard pictograms are `icon` nodes.
- Wire the buttons with `link` so the page works in Present mode (hero button to the sign-up frame, logo to the top frame).
- For a page with motion, load `transitions`; a shader fill can carry a quiet animated hero background, but it does not survive HTML export.

## Check before you finish

- [ ] The outline of claims still matches the page, in order.
- [ ] `screenshot` of the top 900 px only: what it is, who it is for and the button are all visible.
- [ ] `screenshot` of the whole page at max_size 400: the sections have visibly different shapes, and the buttons are easy to find.
- [ ] Headings read as a paragraph on their own.
- [ ] No invented numbers, logos or quotes; placeholders are marked as placeholders in a `note`.
- [ ] `check_layout` and `lint_design` are clean; every text node that should wrap has a width.
- [ ] The primary button uses the same label everywhere.

## Common mistakes

- A hero with a clever line and no explanation of what the product is.
- Three-card feature grids repeated down the page, each card with an icon in a tinted circle.
- A wall of logos nobody asked for, in full colour, fighting the headline.
- Section headings centred above left-aligned content, so the page has no edge to follow.
- Every section in its own rounded, shadowed container on a grey background.
- Two equally loud buttons in the hero, so neither is the action.
- A separate top-level frame for each section, which breaks export, prototyping and the phone version.
