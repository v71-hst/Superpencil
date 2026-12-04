# Better charts

> Use when: drawing a chart or a number display — bars, lines, a donut, a sparkline, a progress ring, a stat tile, a game stat bar or radar — inside a dashboard, a slide or a report.

## The idea

A chart exists to make one comparison obvious. Before choosing a chart type or a colour, say in a sentence what the reader should see ("revenue grew every month except March", "three items account for most sales"). Then pick the form that shows that comparison most directly and remove everything that does not help. A chart that needs a paragraph of explanation is the wrong chart.

## Rules

1. **Pick the form from the question.**
   - How much, across categories: horizontal or vertical bars, sorted by value.
   - How it changed over time: a line (many points) or vertical bars (few periods).
   - Share of a whole: a single stacked bar or a donut, for two to five parts only.
   - One number against a goal: a progress bar or ring with the number written out.
   - Relationship between two measures: a scatter.
   - Just the number: a stat tile. Often the best chart is no chart.
2. **Bars start at zero.** A bar's length is the value; cutting the axis lies. Lines may use a narrower range when the change is the point, with the axis labelled.
3. **Label directly.** Put the value at the end of the bar and the series name at the end of the line. A legend makes the reader look back and forth; use one only when direct labels cannot fit.
4. **Colour means something or it is grey.** One accent for the series or bar the message is about, neutral grey for the rest. Separate hues only for truly different categories, five at most, and never red/green as the only difference.
5. **Strip the scaffolding.** No chart border, no background fill, no 3D, no shadows. Gridlines: a few, horizontal only, very light, or none when bars carry labels. Axis lines and ticks only where they help reading.
6. **Sort and limit.** Categories in value order unless they have a natural order (time, stages). More than about seven categories: show the top ones and group the rest as "Other".
7. **Numbers are formatted for people.** 12.4k, not 12,431.87, unless precision matters. Units once, in the title or axis label. The same precision across the chart.
8. **The title states the finding.** "Sign-ups doubled since launch", with the measure and period as a smaller subtitle. "Sign-ups by month" tells the reader to do the work themselves.
9. **Stat tiles: number, label, comparison.** The number large, a short label, and one comparison (up 12% on last week, or 340 of 500). A sparkline only if the trend is the point.
10. **Small charts stay simple.** A sparkline has no axes or labels except perhaps the last value. A ring shows one percentage. Do not shrink a full chart into a tile.

## Sizes to start from

- Bars 16–32 thick with a gap of about half the bar's thickness; rounded ends 2–4, or none. Corner rounding only on the value end.
- Lines 2 px, points shown only when there are few of them or one is highlighted.
- Donut ring thickness 12–20% of the diameter; put the total or the key figure in the middle.
- Axis and label text 11–13 in dashboards, 20–24 on slides. Stat tile number 28–40 in apps, 96 or more on slides.
- Game stat bars: 8–16 tall, a darker track behind the fill, the value as text beside or inside when the bar is tall enough.

## In Superpencil

- **Bars** are frames in an auto-layout row or column: a horizontal frame with `alignItems: "end"` holding one rectangle per value, each with a height computed from the value (value / max × plot height). For horizontal bars, a vertical frame of rows, each row a label, a bar rectangle with a computed width and a value text.
- **Donuts and rings** are `ellipse` nodes with `innerRadius` (0.7–0.8 for a ring), `startAngle` and `sweepAngle`. One ellipse per segment in a `layout: "none"` frame, each starting where the last ended; a full-sweep ellipse underneath is the track. Put the centre text in the same frame, centred.
- **Lines and areas** are `path` nodes: compute the points, write the SVG path data in a `viewBox` the size of the plot, and set stroke only for a line or a gradient fill for an area. `insert_svg` is a quick way to bring a whole line chart in as editable paths.
- **Charts that should react to data**: a `script` node. Write the generator with `write_asset` (inputs for the values, colours and labels), and the chart redraws when its `inputs` change. Good for bars, sparklines, radars and heatmaps that repeat across a file.
- Colours come from variables: one accent, one or two neutrals for the rest, a track colour, a gridline colour. Check them in both themes.
- Build the stat tile, the legend item and the axis label as components; a dashboard of six tiles is six instances with overrides.
- Use tabular or mono digits for values so they do not jitter between tiles.

## Check before you finish

- [ ] You can state the chart's message in one sentence, and the title says it.
- [ ] `screenshot` at max_size 400: the message still reads at thumbnail size.
- [ ] Bars start at zero; segments of a donut add up to the whole (sweep angles total 360).
- [ ] Values are labelled directly, or the legend is next to what it explains.
- [ ] No more than five hues; the important series is the only saturated one.
- [ ] Bar heights and angles were computed from the numbers, not placed by eye.
- [ ] Text contrast and size pass `lint_design`; `check_layout` shows no clipped labels.
- [ ] The chart is still understandable in greyscale.

## Common mistakes

- A pie or donut with eight slices and a legend.
- A rainbow of bar colours where colour carries no meaning.
- Decorative charts with invented, perfectly smooth data filling a dashboard.
- Dual axes, 3D effects, gradient-filled bars, drop shadows.
- Gridlines and axis labels darker than the data.
- Bars drawn at guessed heights that do not match their labels.
- A sparkline in every tile whether or not the trend matters.
