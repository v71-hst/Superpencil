# Unslop

> Use when: a screen already exists and looks AI-made, generic, templated or like "slop", and the job is to fix it: "unslop this", "make it not look AI", "this looks like every other game / app", or cleaning up a screen that you or another AI just made. Made for game UI first, and works for apps and pages. For a screen that does not exist yet, load un-ai instead.

Adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0. Changed: reworked for game screens, with measurements from shipped games, and for Superpencil. Keep this credit in copies.

## The idea

Slop is not ugliness. It is a screen full of decisions that nobody made: the usual boxes, the usual glow, the usual words, and spacing that is whatever got typed that day. Unslopping fixes the craft and keeps the product. Every feature, item, price and button stays; every size, colour, word and picture becomes deliberate.

The difference is mostly **where the richness goes**. Slop spreads colour and effects over the panels, borders, buttons and labels. Good game UI keeps those quiet and spends everything on one thing: the item, the character, the world behind the menu.

Removing slop is half the job. A screen that is clean but could belong to any game is only the next template.

## The steps

**1. Look.** `screenshot` at full size, then as a thumbnail (max_size 300). For a game, load `game-ui` now (and `roblox-ui` for Roblox): the numbers and layouts are there.

**2. Audit.** Go through "Signs of slop" and list each one you find: one line, with the layer id. Count boxes, buttons, text sizes, colours, radii, glows and words. These are your *before* numbers. Do not fix anything yet.

**3. Decide how much to change.**
- **Heavy**, signs in layout, colour, type and words: all nine passes.
- **Light**, a designed screen with a few signs left: fix only those. Keep layout, palette and type. Bigger ideas go to the user as suggestions.
- **None**: say so, and offer two or three small refinements with exact values. Never change a good screen just to make it different.

**4. Write the direction** (next section) and show it to the user with the audit. Wait for an answer when it is partly a guess, or when a whole set of screens will follow it. Otherwise carry on: you are working on a copy.

**5. Copy.** Work beside the original, in a frame named `<name> / unslopped`. The original stays untouched. For a light job duplicate it. For a heavy one a new frame is quicker: the layout changes anyway.

**6. Do the passes in order,** each across the whole screen before the next one.

**7. Compare.** Both frames side by side, count again, run the checks. If the numbers barely moved, you repainted it: go back to pass 1.

## Direction

Five short lines, taken from the game itself: its art, maps, item names, logo, the other screens in the file. Never from what is popular. If nothing tells you, ask, or choose and say that you chose.

- **Game.** What you do in it, who plays it, on what. And what the player came to *this* screen to do.
- **Character.** Two or three concrete words, like `cramped, greasy, loud` or `ceremonial, cold, exact`. Not allowed, because they describe every template: sleek, modern, clean, minimal, premium, epic, immersive, futuristic.
- **World.** Who inside the game made this panel, and out of what? An army clerk's form, a trader's crate lid, a cockpit readout, a sticker sheet. This decides edges, colour, font and wear.
- **Moment.** The one thing on this screen that gets the colour and the detail: the gun on the bench, the pet, the armour on your character, the number you just earned.
- **Signature.** One small detail only this game would have, used the same way everywhere. Splatoon 2 hangs its items on shop tags. Battlefront II and Jedi: Survivor set a line of alien letters by the title. Hades puts the price on the floor beside the item. One detail, not five; find yours, do not borrow these.

A real logo, colour or typeface that the game already has stays, and the direction is built around it.

## The passes

Cutting and layout come first because everything after depends on them. Words come before type because the length of a title decides its size. Pictures and motion come last because they should fit a screen that already works without them.

**1. Cut.** Delete what nobody would miss: the line under the title that repeats it, the box around a box, the icon that decorates, the glow, the tag that says what the colour already says, the same button on every tile. When unsure, hide it and screenshot: did anything get harder?

**2. Layout.** Give the moment at least twice the area of the next thing. Turn a grid of equal cards into what the content is: one large and several small, a list with a detail panel, a picture with a price. Put currency, back and confirm where players look for them. In a HUD, clear the middle and give each cluster one corner or edge.

**3. Spacing.** Everything on a 4 px step. Same kind of thing, same size, same gap. Space inside a group is at most half of the space between groups. Icons in one column, labels on one line, numbers right-aligned in one column. One margin for the whole screen, and nothing important outside the safe area.

**4. Words.** The title names the place ("Armoury"), not a greeting or a promise. A button says what happens ("Buy", "Equip"), and the price can be the button. No exclamation marks unless a character is speaking, no full stop on labels, one format for all numbers. Real item names and prices from the game, never changed. If they are missing, use uneven stand-ins and mark them. Words that repeat the rarity can go from a name ("Epic Oxygen Tank" with an EPIC tag) when the game's own name is without them.

**5. Type.** One family for the interface and at most one for titles, picked for the character. Four or five sizes with clear steps, two weights. Numbers with fixed-width digits so they do not jump. Nothing the player must read under the sizes in `game-ui`.

**6. Colour.** One ramp of dark-to-light tinted toward the world, three text roles from it, one accent. The accent marks what is selected and the one main action, nothing else. Rarity, team, health and currency keep their own colours, and only on the thing they describe. Take out gradients between two hues, coloured glows, neon outlines and colour fog behind panels.

**7. Shape and material.** One way of making a surface: flat plate, cut corner, torn paper, wooden frame, thick outline. One corner shape for each kind of thing. Inner radius = outer radius minus the padding between them. Put the material in the panel's edge or the title bar, not over the whole surface. Cut, slanted, stepped and notched boxes are one property (`shape` on the frame, `get_guide` topic `shapes`), so there is no reason to fall back on `cornerRadius: 16`.

**8. Icons and pictures.** Real item art, large, in place of an icon in a tinted square. Emoji out. One icon set, one size, one line weight, in the colour of the text beside it. Missing art: a plain frame named `Picture needed: <what>`, never decoration to fill the hole.

**9. States and motion.** One loud selected state, and nothing else on the screen may look like it. Then locked, owned, can't afford, pressed and gamepad focus, each readable without colour, and none of them hiding the price. Take out anything that pulses, floats or shines for no reason; keep a quick answer to every press and one bigger moment for a purchase or a reward.

## Signs of slop

**In games**

| What you see | Why it reads as slop | What to do |
|---|---|---|
| A dark see-through panel, thin cyan or purple outline, soft glow | The panel every AI gives every game | Build the panel from the world: its edge, its colour, its wear |
| Rounded 16 px cards with soft shadows | The web's shape. Only about one in five shipped menus uses plain rounded boxes, mostly games that are round all over | Square, cut, slanted, torn or drawn corners, unless the game's own shapes are round |
| 6 or 8 equal cards, each with icon, name, tag, description, price and BUY | A product grid. Eight buttons shout the same word | Picture, name and price on the tile. Description and one Buy button for the selected item only |
| Every tile glows in its rarity | If everything glows, rarity says nothing | Rarity in one small place: a corner, a bar, the name's colour |
| Every button a different bright gradient, thick outline and shine | The stock simulator pack | One button style. The main action gets the colour. Outlines and gloss only if the game's art has them |
| Corner brackets, hexagons, scan lines, "SYS.01 // ONLINE" | Sci-fi filler | Keep it only if this world has that machine. One detail, with something true written in it |
| Orbitron or another "techno" font, or everything in wide capitals | Style standing in for a voice | A readable font with character. Capitals for short titles, tabs and names; normal case for sentences |
| Plates behind every HUD element, all four corners full, all the same weight | A dashboard on top of a game | Health and what is in your hands stay. The rest shows when it changes. Outline or shadow on the text instead of a plate |
| Sidebar with icons, stat cards, a chart | A web app in the middle of a game | Tabs along the top, content over the world, numbers beside the thing they describe |
| "Upgrade your arsenal", "LEGENDARY LOOT AWAITS!", "Epic Sword", 1,000 / 5,000 / 10,000 | Written by nobody | The name of the place, real items. Real prices stay as they are, also when they are round: changing them changes the game |

**In any screen**

| What you see | What to do |
|---|---|
| Boxes inside boxes inside a box | Two levels at most. Space and one line do the rest |
| Purple to blue, gradient text, blurred colour blobs, glass panels | One surface colour, solid text |
| Everything centred and even | Align to one edge. Centre only short, single messages |
| A small coloured label in capitals above every title | Delete it; if the title then makes no sense, fix the title |
| Tag, tab, button and count all the same pill | Each looks like what it is. Counts and most tags are plain text |
| Huge title, then small grey for all else | Title, name, text and number each have a size. Text to be read is not grey |
| Gaps of 13, 7 and 31, rows of three heights | One step scale, one row height |
| Emoji or sparkles as icons | One drawn icon set, or the word |
| "Seamless", "unleash", "next-level", "Not just X. It's Y." | Say what it does, with the real noun and number |
| Numbers as `1200`, `1.2K` and `1,200` on one screen | One format |

**What a cleaned screen falls back to.** Not slop, but still nobody's decision. Three or more of these without a reason from the game means one template was swapped for another:

- near-black, one orange or acid green, hairlines round everything, tiny wide-spaced capitals, coordinates as decoration;
- cream paper, brown outline, serif title, soft round corners, for every "cosy" game;
- a white or cream page, a serif headline with one word in italics, a terracotta accent;
- cards with a coloured strip down the left side, a small pulsing dot beside "Live".

## Where games differ from the web

Web unslopping makes things light, grey and small. Do not carry that over:

- **Weight.** Web titles go to 400 to 500. Text over a moving world needs 600 or more, and an outline or shadow.
- **Capitals and slant.** Fine for titles, tabs and item names when the game's lettering is like that. Not for sentences.
- **Surfaces.** They may have real colour, texture (a `texture` fill: one material that belongs to the world, kept quiet behind text) and a visible edge. A hairline at 8% disappears over a bright sky.
- **Size.** 14 px body text is unreadable from a sofa or on a phone.
- **Loudness.** A cartoon game should stay loud. Unslopping it means one voice, not a quiet one: thick outlines everywhere or nowhere, one yellow button and not six.

For an app or a web page use the web values: weights 400 to 600, normal case, neutral surfaces with quiet lines, one accent, radius 8 to 10 on controls and 12 to 16 on cards, body 14 to 16. Load layout and colors for the rest.

## What to leave alone

- The user's brand, art style, palette and typeface, even when they are on the lists above. Use them better: less, and in the right places.
- What players rely on: close in the corner, currency at the top, back at the bottom, red for "can't afford".
- Readability. Quiet does not mean pale grey text or tiny targets.
- Facts. Never invent items, prices, odds, player counts or quotes to make it feel specific. Mark the gap and tell the user.
- Its family. If the screen belongs to a set, unslop the shared components, or stay inside their style.

## In Superpencil

- Audit: `screenshot`, `get_tree` for boxes in boxes, `get_nodes` for real radii, fills and effects, `variables` with no arguments for the most used loose colours, `lint_design` for fonts, contrast and tiny text. `search_nodes` with type `text` lists all the words.
- Find the world before inventing one: other frames, image fills, `list_components`, `note` and `context` layers, and the user's `selection`.
- Duplicate: `apply_operations` with `duplicate` and `props: { "x": <right of the original>, "name": "Shop / unslopped" }`. The copy has new ids: read it with `get_tree` first.
- Never duplicate a component to unslop it. Change the copy of the screen, and when the user agrees, change the component so every use follows.
- Light: one `apply_operations` batch for each pass, with a `description`, so the user can undo one pass and keep the others. Heavy: `insert` one new frame beside the original with all nine passes applied, then list what the old one could do and check that each thing is there.
- A box that does nothing: `move` its children up, `delete` it, then check the parent's `gap`.
- Set ramp, text roles, accent and radius as `variables` first and point layers at them with `$name`.
- Keep what the build relies on: `link`, component `states`, `slot`, and `roblox` settings and names on the layers you keep.
- Judge a HUD over a real gameplay picture (an image fill on a layer at the bottom), once bright and once dark.
- Roblox: finish with `screenshot` and `devices: ["all"]`. Unequal sizes break on phones first.

## Telling the user

Short: the direction in one line, the three or four changes that matter, the before and after numbers, what was removed, and what you need from them (art, names, prices). Say where the two frames are. No manifesto about taste.

## Check before you finish

- [ ] The original is untouched and the new version sits beside it.
- [ ] Everything the old screen could do, the new one can do, or the user agreed to drop it.
- [ ] The direction is written, and you can point to where each of its five lines shows.
- [ ] In the thumbnail one thing is clearly first, and it is the moment.
- [ ] Boxes and words are down by about a third or more; no box deeper than two; at most five text sizes.
- [ ] Every gap is on the 4 px step, and equal things are equal.
- [ ] The accent appears only on the selection and the main action.
- [ ] Swap test: put another game's logo on it. At least two things on the screen would now be wrong.
- [ ] Fewer than three items from "What a cleaned screen falls back to".
- [ ] No invented facts. Every gap is marked and reported.
- [ ] `lint_design` is clean, and for games the checks in `game-ui` pass.

## Common mistakes

- Starting with the colours. It feels like progress and leaves the template in place.
- Turning a loud, happy game into a grey app.
- Swapping the neon panel for the near-black-and-orange one.
- Adding "character" (grain, brackets, rivets, stickers) on top of the same eight cards.
- Removing so much that a feature, a price or a needed label is gone.
- Making it quiet by making it pale: grey on grey is still slop, and harder to read.
- Copying the signature of a famous game instead of finding this one's.
- Changing the user's only copy.
