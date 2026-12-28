// Which side panels are on screen, and the room they leave. The panels float over the canvas and the editor often runs
// in a split VS Code pane, so a narrow pane cannot show everything that is open. Everything that shows a panel, opens
// one, or fits a design into the free canvas asks here. Pure functions on the store's state, with no imports: the store
// itself loads this file.
//
//   wide    from 900 px   both panels, as leftOpen / rightOpen say
//   middle  620 - 899 px  one panel: the one opened last
//   small   below 620 px  one panel, and only if it was opened at this size
//
// Selecting a layer never opens or closes a panel in a narrow pane: it would cover the layer just clicked, and the
// second click of a double click would land on the panel.

export type Side = 'left' | 'right';
export type Pane = 'wide' | 'middle' | 'small';
export type PanelState = {
  /** What is open when there is room for it. A narrow pane shows less, but never changes these by itself. */
  leftOpen: boolean;
  rightOpen: boolean;
  pane: Pane;
  /** The panel opened last: `small` if that was in a small pane, `was` what closing it in a narrow pane goes back to. */
  panelAsked: { side: Side; small: boolean; was: boolean } | null;
  /** Height the panel along the bottom takes ("See it on every device"), with its gap; unset while it is closed. */
  dockHeight?: number;
};

/** What the chrome covers: the top row (styles.css --bar-h) and a panel with its gaps (--panel-w and --gap). */
export const CHROME = { top: 68, side: 264 + 12 * 2 };

export function paneOf(width: number): Pane {
  return width >= 900 ? 'wide' : width >= 620 ? 'middle' : 'small';
}

export function panelsShown(s: PanelState): { left: boolean; right: boolean } {
  if (s.pane === 'wide') return { left: s.leftOpen, right: s.rightOpen };
  const side = s.panelAsked && (s.pane === 'middle' || s.panelAsked.small) ? s.panelAsked.side : null;
  return { left: side === 'left' && s.leftOpen, right: side === 'right' && s.rightOpen };
}
export const leftShown = (s: PanelState) => panelsShown(s).left;
export const rightShown = (s: PanelState) => panelsShown(s).right;

/** The canvas's edges that the chrome covers right now, in px. */
export function chromeInsets(s: PanelState) {
  const { left, right } = panelsShown(s);
  return { left: left ? CHROME.side : 0, right: right ? CHROME.side : 0, top: CHROME.top, bottom: s.dockHeight ?? 0 };
}

/**
 * CSS variables for the bars that float at the top of the canvas (Sections viewer, "editing state", review): the span
 * between the panels, clear of the round button that opens the design panel. In a small pane with a panel open that
 * span is too thin to share with the button, so the bars go below it.
 */
export function chromeMargins(left: boolean, right: boolean, pane: Pane): Record<string, string> {
  const below = pane === 'small' && left;
  return {
    '--free-left': `${left ? CHROME.side : 12}px`,
    '--free-right': `${right ? CHROME.side : below ? 12 : 68}px`,
    '--free-top': `${below ? CHROME.top + 52 : CHROME.top}px`,
  };
}

/**
 * The state after the user opens or closes a panel: useStore.setState(s => showPanel(s, 'left', true)). In a narrow
 * pane the panel takes the place of the one on screen, and closing it puts leftOpen / rightOpen back to what they were
 * before it was opened there. So a pane made wide again shows what was open before, plus the panel on screen now.
 */
export function showPanel(s: PanelState, side: Side, show: boolean): Partial<PanelState> {
  if (panelsShown(s)[side] === show) return s;
  const asked = s.panelAsked;
  const open = { left: s.leftOpen, right: s.rightOpen };
  const wide = s.pane === 'wide';
  // What the one panel of a narrow pane replaces, or what is being closed.
  if (!wide && asked) open[asked.side] = asked.was;
  let next: PanelState['panelAsked'] = null;
  if (show) {
    next = { side, small: s.pane === 'small', was: wide || open[side] };
    open[side] = true;
  } else if (wide) {
    open[side] = false;
    if (asked?.side !== side) next = asked;
  }
  return { leftOpen: open.left, rightOpen: open.right, panelAsked: next };
}

/** Where the user's choice to hide the design panel is kept (localStorage; see designPanel.ts). */
export const DESIGN_PANEL_KEY = 'pen.designPanel';

/** The state after the user hides the design panel: unlike showPanel(s, 'right', false), a wider pane does not bring it back. */
export function hideDesign(s: PanelState): Partial<PanelState> {
  return { rightOpen: false, panelAsked: s.panelAsked?.side === 'right' ? null : s.panelAsked };
}

export function togglePanel(s: PanelState, side: Side): Partial<PanelState> {
  return showPanel(s, side, !panelsShown(s)[side]);
}

/** The state after the window changed its width; the same object while the pane stays the same kind. */
export function resized(s: PanelState & { selection: string[] }, width: number): Partial<PanelState> {
  const pane = paneOf(width);
  // A hidden VS Code tab can report no width at all.
  if (!width || pane === s.pane) return s;
  let asked = s.panelAsked;
  // On screen in a wide pane: from now on it counts as open like any other.
  if (pane === 'wide') asked = asked && { ...asked, was: true };
  // The design panel is open from the start, so nobody opened it "last": it stays if a layer is being worked on.
  else if (s.pane === 'wide' && !asked && s.rightOpen && s.selection.length) asked = { side: 'right', small: false, was: true };
  return { pane, panelAsked: asked };
}
