# Better app screens

> Use when: designing a desktop or web application that people work in for long stretches — a dashboard, an admin panel, an editor, a settings area, a CRM, a creator or developer tool.

## The idea

An application is a workplace. People come back to it every day, learn where things are, and want to get through their task with as little reading and clicking as possible. So the design optimises for repeat use, not first impressions: a stable frame that never moves, dense but ordered content, the common action always in the same place, and nothing decorative competing with the data.

## Rules

1. **Start from the objects and the verbs.** List what the user manages (projects, orders, players, assets) and what they do to each (create, find, compare, edit, publish). Navigation is the list of objects; toolbars and menus are the verbs. Screens designed from a list of "pages" drift into dashboards nobody needs.
2. **One shell for the whole product.** Navigation on the left (220–280 wide, or a 56–72 icon rail), an optional top bar for search and account, the content in the remaining space. The shell is identical on every screen; only the content region changes.
3. **Every object gets the same three views.** A collection (table or list with filter, sort, search), a detail (the one record, its properties and history), and a create/edit form. Design these three well once and the rest of the app follows.
4. **A page has one header line.** Title on the left, the page's primary action on the right, secondary actions beside it as quieter buttons or in a menu. Breadcrumbs above the title only when the hierarchy is three or more levels deep.
5. **Density is a feature.** Body text 13–14, rows 32–44 tall, padding from the low end of the spacing scale. A work tool that shows six rows per screen wastes the user's day. Keep density even: dense table, dense form, dense sidebar.
6. **Flat first.** Separate regions with a 1 px line or a small change of background, not with floating cards and shadows. Shadows are for things that really float: menus, popovers, dialogs.
7. **A dashboard answers questions, in order.** At most four headline numbers, each with a comparison (previous period, target). Then the one chart that explains them, then the list of things needing action. If a tile would not change what the user does today, cut it.
8. **Side panels before dialogs, dialogs before new pages.** Editing a record's details fits a right-hand panel that keeps the list visible. Dialogs are for short, blocking decisions. A full page is for long, focused work.
9. **Keyboard and bulk are part of the design.** Show selection checkboxes and what appears when rows are selected; show the shortcut next to commands in menus; give search a visible home.
10. **Design the unhappy paths.** No data yet, no results for this filter, no permission, still loading, failed to save. These are most of what a new user sees.

## Sizes to start from

- Frame 1440 × 900 (also check 1280 × 720, the smallest laptop that matters). Sidebar 240; top bar 48–56; content padding 24–32.
- Table rows 36–40; form fields 32–36 tall with 13–14 text; buttons 32–36.
- Right-hand detail panel 360–480. Dialogs 400–560 wide.
- Forms: one column, labels above, max field width about 480 even on a wide page.

## In Superpencil

- Build the shell as one component: a horizontal frame with the sidebar (fixed width, height `"fill_container"`) and a vertical frame holding the top bar and a content `slot`. Each screen is an instance of the shell with its own content in the slot, so a navigation change is one edit.
- Sidebar items, table rows, form fields, buttons and badges are components with `states` (hover, pressed, disabled; add your own such as selected). Mark the current navigation item by setting the instance's `state`.
- Tables: load `data-tables`. Charts: load `charts`. Forms and dialogs: `interface` and `ui`.
- Put surface, border, text and accent colours in variables with a Light and a Dark value, and spacing and radius in number variables. Check `variables` before adding any: reuse beats duplicate tokens.
- A side panel or dialog over a screen: duplicate the screen frame, add a scrim rectangle and the panel with `layoutPosition: "absolute"`, and `link` the opening button to that frame with `dissolve`.
- Organise by object: `sections` (create) per area (Orders, Players, Settings) and `sections` (focus) on the one you are editing; app files grow past fifty frames quickly.
- Fill tables and lists with believable data (load `writing`): varied lengths, a long name, a zero, a negative, a missing value.

## Check before you finish

- [ ] The shell is pixel-identical across screens (it is one component, not copies).
- [ ] Each object has a collection, a detail and a form, and they link to each other in Present mode.
- [ ] Each screen has exactly one primary button.
- [ ] `screenshot` at max_size 400: you can tell navigation, header and content apart, and find the primary action.
- [ ] The design still works at 1280 wide: nothing essential is cut off, the table has a plan for extra columns.
- [ ] Empty, loading and error versions exist for at least the main collection screen.
- [ ] `lint_design` is clean: no literal colours that duplicate a variable, no layout problems.

## Common mistakes

- A "dashboard" of eight equal cards with big numbers and sparklines that answer no question.
- Marketing-page proportions in a tool: 18 px body text, 64 px padding, hero-sized headings.
- Every panel a white rounded card with a shadow on a grey page.
- Navigation that changes between screens, or two navigations (sidebar and top tabs) with overlapping jobs.
- Primary actions hidden in a three-dot menu while the header sits empty.
- Detail pages that are just the edit form with the fields disabled.
- Designing only the full, happy state with perfect, same-length sample data.
