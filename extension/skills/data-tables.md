# Better data tables

> Use when: designing a table, a data grid, a leaderboard, a price or plan comparison, an inventory or item list with columns — any place where rows of records are compared across the same fields.

## The idea

A table is for comparing. The eye runs down a column to compare values and across a row to read one record, so everything in the design serves those two movements: columns aligned so values line up, rows quiet enough to scan, and the one column that identifies the row made easy to find. Decoration that interrupts either movement (heavy grids, zebra stripes plus borders, centred everything) makes a table slower to read.

## Rules

1. **Choose columns by the decision.** Ask what the reader decides from this table, and keep the five to eight columns that inform it. The rest go to the detail view or a column chooser.
2. **The identifying column comes first** and is the strongest: the name, the title, the item. It is left-aligned, slightly heavier, and is usually the link to the detail view.
3. **Align by type.** Text left. Numbers right, so digits line up by place value. Dates and short codes left. Status and icons left or centred, but the same way in every row. A header is aligned the same way as its column.
4. **Numbers get tabular figures and consistent precision.** Use a font with fixed-width digits (or a mono face) for numeric columns, the same number of decimals down a column, units in the header rather than in every cell.
5. **Quiet rows.** One thin horizontal line between rows is enough; no vertical lines unless the table is a true spreadsheet. Pick lines or zebra striping, not both. Row hover and selection are a soft background change.
6. **Row height matches the use.** Compact 32–36 for work tools, regular 40–48, comfortable 52–64 when a row has two lines or an avatar. Cell padding 12–16 horizontally; the first and last cells take the table's outer padding.
7. **Headers are labels, not headlines.** Smaller or same size as the cells, medium weight, a muted colour, short. Show the sort arrow on the sorted column only.
8. **Width follows content.** Fixed widths for predictable things (date, status, amount, actions), one flexible column for the text that varies (the name or description). Long text truncates with an ellipsis on one line; never let one row grow taller than the others without meaning to.
9. **Status is a word, with colour as support.** "Paid", "Failed", "Draft" in a small badge or with a dot. Never colour alone. At most four or five distinct statuses.
10. **Actions stay out of the way.** One obvious row action can be visible; the rest sit in a trailing menu or appear on hover. Bulk actions appear in a bar when rows are selected.
11. **Surround the table with its tools.** Above: title or count, search, filters, the create button. Below: pagination or "showing 1–50 of 312". Design what a filtered-to-nothing table looks like.

## Sizes to start from

- Cell text 13–14 in tools, 15–16 on marketing comparison tables. Header text 12–13.
- Column widths: checkbox 40, avatar-plus-name 220–320 (flexible), status 100–120, date 120–140, amount 100–120, actions 48–96.
- Leaderboards: rank 48–64 right-aligned, player flexible with avatar 28–32, score right-aligned in tabular figures; the viewer's own row is pinned or highlighted.
- Comparison tables: feature names in the first column (flexible), one fixed column per plan (160–220), ticks and short values centred within plan columns.

## In Superpencil

- A table is a vertical frame (`layout: "vertical"`, gap 0, width `"fill_container"`). The header and every row are horizontal frames with the same children in the same order and the same widths, so columns line up without a grid.
- Make the row a component. Each cell is a child frame with a fixed width, or `"fill_container"` for the one flexible column; put the text inside the cell and set the cell's `justifyContent` to `end` for numeric columns. The row line is a bottom-only stroke: `strokeWidth: { "bottom": 1 }`.
- Keep column widths in number variables (`col-status: 112`) and reference them from header and row cells, so resizing a column is one `set_variables` call.
- Give the row `states` for hover and selected, and a `slot` in the trailing cell when actions differ per table.
- Truncation: cell text with `textGrowth: "fixed-width-height"`, a height of one line, inside a cell with `clip: true`. Check it with a deliberately long value.
- Many rows from data: instantiate the row once per record in a single `apply_operations` batch with `overrides` for each cell, or use a `script` node that returns the rows from an inputs array when the table is illustrative.
- Numeric font: a face with tabular digits, or a mono family such as "Roboto Mono" or "JetBrains Mono", set on numeric cells only.
- Load `app-screens` for the page around the table and `writing` for realistic cell content.

## Check before you finish

- [ ] `screenshot` the table and trace each column's edge: header and cells share it in every row.
- [ ] Numbers are right-aligned with the same precision down each column.
- [ ] The identifying column is the easiest thing to find in a row.
- [ ] Sample data includes a long name, a large number, a zero, an empty value and each status.
- [ ] Lines or stripes, not both; no vertical rules unless needed.
- [ ] `check_layout` on the table: no clipped or overflowing text you did not intend.
- [ ] Empty and no-results states exist, plus selection with a bulk bar if rows are selectable.
- [ ] The table still works at the narrowest width the screen supports (which columns drop first is decided).

## Common mistakes

- Centring every column, so neither text nor numbers can be scanned.
- Header row in a strong brand colour that outweighs the data.
- A full grid of borders around every cell.
- Rows built by hand with slightly different widths, so columns wander.
- Coloured status dots with no label, or six badge colours with no agreed meaning.
- Ten action icons repeated in every row.
- Perfect sample data (same-length names, round numbers) that hides every real layout problem.
