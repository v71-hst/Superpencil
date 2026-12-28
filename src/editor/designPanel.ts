// The design panel on the right is a plain on / off switch: hidden means hidden, in every design and after a restart,
// until the user shows it again. Only the user's own switch goes through here; nothing else may open the panel.
import { useStore } from './store';
import { DESIGN_PANEL_KEY, hideDesign, rightShown, showPanel } from './chromeSpace';

export function setDesignPanel(show: boolean) {
  useStore.setState(s => (show ? showPanel(s, 'right', true) : hideDesign(s)));
  try {
    localStorage.setItem(DESIGN_PANEL_KEY, show ? 'shown' : 'hidden');
  } catch {
    /* private mode: it lasts as long as this editor */
  }
}
export const toggleDesignPanel = () => setDesignPanel(!rightShown(useStore.getState()));

/** Follows the switch when it is used in another open design. */
export function installDesignPanel() {
  const follow = (e: StorageEvent) => {
    if (e.key !== DESIGN_PANEL_KEY || !e.newValue) return;
    useStore.setState(s => (e.newValue === 'hidden' ? hideDesign(s) : { rightOpen: true }));
  };
  window.addEventListener('storage', follow);
  return () => window.removeEventListener('storage', follow);
}
