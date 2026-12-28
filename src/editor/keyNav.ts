// Whether someone is moving through the controls with Tab. Space pans the canvas and Enter opens the selected layer,
// unless Tab was used to reach a button: then they press that button.
let byKeys = false;

/** Called once when the shortcuts are installed. */
export function watchKeyNav() {
  addEventListener('keydown', e => e.key === 'Tab' && (byKeys = true), true);
  addEventListener('pointerdown', () => (byKeys = false), true);
}

export function pressesControl(e: KeyboardEvent): boolean {
  return byKeys && (e.key === 'Enter' || e.key === ' ') && !!(e.target as Element | null)?.closest?.('button, select, a[href], summary');
}
