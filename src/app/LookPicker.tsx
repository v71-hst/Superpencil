// The looks of the dark and the light theme, as small windows in their own colours. In the app's settings and the
// editor's; the colours are in looks.css.
import React from 'react';
import { useStore } from '../editor/store';
import { LOOKS, lookOf, storedLooks, type Mode } from './looks';
import { setSetting, useAppState } from './state';

/** `onPick` gets the choice while it is being kept; it is shown already, and rejects when it could not be. */
export function LookPicker({ onPick }: { onPick: (saving: Promise<unknown>) => void }) {
  const now = useStore(s => s.uiTheme);
  const settings = useAppState(s => s.state?.settings);
  const looks = settings?.looks ?? storedLooks();
  // Like the system: both themes will be seen, so each has its chosen one.
  const both = settings?.theme === 'system';
  const pick = (mode: Mode, id: string) => {
    const saving = [setSetting('looks', { ...looks, [mode]: id })];
    if (!both && settings?.theme !== mode) saving.push(setSetting('theme', mode));
    onPick(Promise.all(saving));
  };
  return (
    <>
      {(['dark', 'light'] as const).map(mode => (
        <div key={mode} className="looks" role="group" aria-label={`${mode === 'dark' ? 'Dark' : 'Light'} themes`}>
          <p className="set-help">{mode === 'dark' ? 'Dark themes' : 'Light themes'}</p>
          <div className="looks-row">
            {LOOKS[mode].map(l => (
              <button key={l.id} type="button" className="look-pick" aria-pressed={(both || now === mode) && lookOf(mode, looks) === l.id} onClick={() => pick(mode, l.id)}>
                <span className="look-ring" aria-hidden="true">
                  <span className="look look-small" data-look={l.id}>
                    <span className="look-panel">
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="look-press" />
                  </span>
                </span>
                <span>{l.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
