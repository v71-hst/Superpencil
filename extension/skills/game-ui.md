# Better game UI

> Use when: designing, reviewing or fixing any game screen, in any engine: HUD, shop, inventory, loadout, main menu, pause, settings, dialogue, rewards, results. Sizes, spacing and layouts measured from shipped games. For Roblox load roblox-ui as well.

## The idea

A game screen is not a web page. The player is in a world, often far from the screen or holding a phone, with a thumb or a stick instead of a mouse, and came to do one thing and get back to playing. So shipped games do three things that generated ones do not: they show one thing large, they keep almost everything else to plain rows and small tiles, and they build the panels out of the game's own world.

Start from the numbers here, then move them on purpose. They are what working games do, not a style.

## Sizes to start from

All in px on a 1920 × 1080 frame.

| What | In shipped games | Start with |
|---|---|---|
| HUD, distance from the side edges | 30 to 76, middle 56 | 56, or 96 at the sides and 54 at top and bottom if it is played on a TV |
| HUD, share of the screen it covers | 1 to 9%, middle 5% | Under 8%, in two to four clusters |
| Menu content, distance from the side edges | 40 to 184, middle 96 | 96 |
| Large tiles (shop, packs) | 310 to 410 wide, 3 to 5 across | 4 across, gap 20 |
| Small slots (inventory) | 100 to 150, 3 to 5 across a side panel | 120, gap 12 |
| Gap between tiles | 0 to 40, mostly 16 to 24 | 20 |
| Gap between groups | 2 to 10 times the gap inside | At least twice |
| List row (weapons, items, categories) | 56 to 94 high | 76 |
| Settings row | 36 to 60 high | 60 |
| Side panel | A list 20 to 25% of the width, a grid up to 46% | 420 or 840 |
| Item and help text, top of "l" to bottom of "g" | 18 to 29, mostly 21 | 26 (font size about 28) |
| Subtitles, same measure | 24 to 29 | Font size 46 on a plate, the minimum gameaccessibilityguidelines.com asks for |
| Selected tile, if it grows | 13 to 15% larger | 1.13 |

- **Do not copy the small text.** Many PC games sit below what Xbox asks for on a TV: 26 px at 1080p (18 on a PC, and on a phone 18 px at 100 DPI, growing with the DPI). Let text grow to twice its size without losing anything.
- Contrast 4.5 : 1 for text and anything that carries information, 3 : 1 for large text (52 px and up on a TV) and for locked or disabled things. Over the moving world, measure against the worst part of the picture.
- Touch: about 1 cm on a phone, more when buttons sit side by side. On a TV, controls at least 64 high.
- Lines of up to 40 characters for subtitles and 80 for other text.

## HUD

- The middle belongs to the game. Only a crosshair, a hit or a short prompt goes there.
- One subject for each corner or edge, and keep it there. The common places: health bottom left; weapon, ammo and abilities bottom right; objective top left or top right; map in a corner; a boss's name and bar at the top centre; subtitles bottom centre. On touch screens the bottom corners belong to the thumbs, so health moves to the top or the bottom centre.
- Few parts. Titanfall 2 and Control show one or two clusters. Things nobody is using fade out and come back when they change.
- No plate by default. Shipped HUDs use solid white numbers and shapes with an outline (`stroke` on the text, 2 to 4 px) or a soft shadow, and a gradient or a brush stroke behind sentences.
- Material and shading on panels and backgrounds are texture fills, not pictures from a script: `fill: ["#1E2530", { "type": "texture", "kind": "brushed" }]`, with `vignette`, `glow` or `bevel` for depth (`get_guide` topic `textures`). They have no bands, seams or cut-off edges in the game.
- The number is larger than its label, and mostly it has no label: a bar with "275" reads as health.
- Tilting a cluster a few degrees toward the edge, as several shooters do, ties it to a helmet or a camera. Tilt all of them or none.

## Shop

- **Pick a shape for what is being sold:**
  - *One large, several small*: a featured set, then today's items (Valorant, Fortnite, Apex Legends, COD Mobile). Works for most shops.
  - *List and detail*: rows with name and price, the selected one explained beside it, the seller or the item in view (Hollow Knight, Clair Obscur, Winds of Fortune). For many cheap things.
  - *One offer*: a picture, what you get, a price (Genshin Impact).
  - *A row of packs*: the same thing in 3 to 5 amounts, one marked or larger (Fall Guys, Overwatch, Battlefront II, Dragon Adventures).
  - *In the world*: items on the floor or a table with a price beside them (Hades, Moonlighter).
- A tile is a picture, a name and a price. The picture takes two thirds of it or more. The description belongs to the selected item.
- **The price is the button,** or there is one Buy for the selected item. Not the word BUY eight times.
- Currency at the top right (two out of three of the shops measured), always visible, in the same style as the prices.
- A timer goes beside the heading of the group it belongs to.
- Can't afford, owned, equipped and locked are four looks. The price always stays readable; for the selected item, say what is missing ("240 more") beside or in place of Buy, not only a grey button.

## Inventory and loadout

- Show the thing. In 17 of the 23 inventory and loadout screens measured, the character or the item is the largest thing on the screen, with slots around or beside it.
- Three columns that work: categories, slots, then the character or the selected item. Two are enough for a small game.
- Empty slots are quiet outlines. They say how much room is left.
- Count in one corner of the slot, state in another, rarity as an edge or a corner. Nothing else on the slot; the name shows on selection.
- Comparing beats describing: the change next to the number (`84`, `+12`).
- Tabs along the top, with the shoulder buttons or keys at both ends if it is played on a controller.

## Main menu and pause

- A picture or the live game, and four to seven words down one side. No cards, no box for each word.
- The first word is what nearly everyone wants, and it can be larger or special ("CLIMB" under a mountain in Celeste, a large PLAY in Brawl Stars).
- In a lobby, the character stands in the middle, Play is the only large bright button, and everything else is small at the edges.
- Pause keeps the frozen game visible and dimmed.

## Settings

- Label left, value right, one line each. Only the current row is bright. An explanation of that row in one fixed place, often with a preview.
- Group with a heading and a gap, not with boxes. The space between groups is about 1.5 to 2 times the space between rows.

## Dialogue, rewards and results

- Dialogue: name, two or three short lines, one place on the screen, and a portrait or the speaker in view. Colour only the word that matters.
- Reward: one item at a time, large, with its name. A row for the rest. In a track of rewards the last one is larger.
- Results: win or lose as the largest word, then the two or three numbers that changed something, then one way out.

## Type, colour and shape

- **Font:** from the game's logo or world for titles and names; something plain with open shapes for sentences. Test it at the smallest size with the longest item name.
- **Capitals** are normal in games for titles, tabs, names and buttons. Never for descriptions.
- **Colour:** most menus are one tinted dark (or one strong colour in a cartoon game), white text and one accent. The colour comes from item art and from rarity.
- **Selection:** the loudest change on the screen, in one of three ways: the row fills with light and its text turns dark, a bright 3 to 6 px outline, or the tile grows. Two together are fine for a controller.
- **Corners:** square, cut, slanted, torn or drawn in about four of five menus. Plain rounded boxes belong to games that are round all over, like Animal Crossing and Fall Guys. Make them with a `shape` on the frame (`corners: cut 18, sharp`, `skew: 34`, `bottom: slant(34)`; `get_guide` topic `shapes`), so they keep their cut at any size.
- **Material** is one or two real things: the wooden frame in Dredge, the shop sign with bulbs in Balatro, the brush strokes in Metaphor. The rest of the panel is flat, so text stays readable.

## Input and screens

- Controller: every control can be reached with four directions, focus is unmistakable, back is always the same button, and the bottom edge shows what the buttons do. Change the pictures of the buttons with the device.
- Touch: main actions near the thumbs, nothing important under them, no hover.
- Shrinking a 1080p menu to fit a phone makes 28 px text about 10 px. Phones need their own layout: fewer rows in view, larger text, one panel at a time.
- Wide and narrow screens: clusters keep their corner, tiles go from 4 across to 3, side panels become full panels.
- Long words: German is about a third longer than English. Leave room or let the text wrap.

## In Superpencil

- One top-level frame for each screen state at 1920 × 1080 with `layout: "none"`, clusters inside it as auto-layout frames. Name each cluster by its corner (`HUD / bottom-left health`).
- A real gameplay picture as an image fill at the bottom, so contrast is judged against the world.
- For the safe area, a rectangle named `Guide / safe area` (x 96, y 54, 1728 × 972, outline only), with `enabled: false` before handing over.
- Tile, slot, row, button, currency and tab as components with `states`: selected, pressed, locked, owned, can't afford.
- `variables` for the ramp, accent, rarity colours, margin and gap, so all screens of the game move together.
- Reading someone else's screen for its spacing: `analyze_image` on the picture. Take the proportions, not the look.
- `lint_design` with the longest item name and the largest price in place.
- `screenshot` at max_size 300: is the item, the character or the main action still the first thing you see?

## Check before you finish

- [ ] One thing on the screen is clearly the largest, and it is what the player came for.
- [ ] One margin for the whole screen, and nothing important outside the safe area.
- [ ] Gaps between groups are at least twice the gaps inside them.
- [ ] Text that must be read is 26 px or more on the 1080p frame, and still readable on the smallest phone.
- [ ] Exactly one thing looks selected.
- [ ] The HUD covers less than about 8%, and its middle is empty.
- [ ] Currency, back and confirm are in the same place on every menu.
- [ ] Locked, owned, equipped and can't afford can be told apart without colour.
- [ ] The panel's edge, shape or lettering comes from this game's world.

## Common mistakes

- A web dashboard, card grid or sidebar app laid over a game.
- Eight equal cards because eight fit.
- Item art as a small icon, with more text than picture on the tile.
- A HUD that shows everything all the time.
- Copying the text sizes of PC games for a TV or a phone.
- Rarity, new, sale, selected and hover all shown with a glow.
- Materials over the whole panel, so the text sits on wood grain.
- Every menu with its own close button, margins and title style.

## Where the numbers come from

Measured in December 2026 from about 115 screens of more than 70 released games (HUDs, shops, inventories, loadouts, menus), scaled to 1920 × 1080, by hand to within a few pixels. "Middle" is the median. The text, contrast and TV numbers are from the Xbox Accessibility Guidelines 101 and 102, Microsoft's TV design page and gameaccessibilityguidelines.com. They show what is usual, not what is best: a game with a reason can leave them.
