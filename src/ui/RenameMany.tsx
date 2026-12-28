// Rename many layers: type a pattern, see every new name before anything changes.
import React, { useMemo, useState } from 'react';
import { applyNames, renameTargets, type RenameOrder } from '../editor/rename';
import { useStore } from '../editor/store';
import { renamed, suggestPattern } from '../model/rename';
import { NumberField, Select } from './common';
import '../styles/dialogs.css';

export function RenameMany() {
  const [order, setOrder] = useState<RenameOrder>('reading');
  const [start, setStart] = useState(1);
  const targets = useMemo(() => renameTargets(order), [order]);
  const [pattern, setPattern] = useState(() => suggestPattern(targets.map(t => t.name)));
  const names = renamed(targets.map(t => t.name), pattern, start);
  const ready = targets.length > 0 && names.every(Boolean);
  const run = () => {
    if (!ready) return;
    useStore.setState({ modal: null });
    applyNames(targets.map((t, i) => ({ key: t.key, name: names[i] })));
  };
  if (!targets.length) return <div className="dlg-hint">Select the layers to rename first. Layers inside an instance get their names from the component.</div>;
  return (
    <div className="rename-many">
      <input
        className="text-input"
        autoFocus
        aria-label="New name"
        value={pattern}
        onFocus={e => e.target.select()}
        onChange={e => setPattern(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') return;
          e.stopPropagation();
          if (e.key === 'Enter') run();
        }}
      />
      <div className="dlg-hint">
        <b>#</b> is the number (<b>##</b> gives 01, 02) and <b>{'{name}'}</b> is the name it has now.
      </div>
      <div className="rename-row">
        <NumberField label="Start at" value={start} step={1} onChange={v => setStart(Math.round(v))} />
        <Select<RenameOrder>
          value={order}
          title="Which layer gets the first number"
          options={[
            { value: 'reading', label: 'Left to right, then down' },
            { value: 'layers', label: 'Order in the file' },
          ]}
          onChange={setOrder}
        />
      </div>
      <div className="rename-list" role="list">
        {targets.slice(0, 200).map((t, i) => (
          <div key={t.key} role="listitem">
            <span>{t.name}</span>
            <b>{names[i] || '(empty)'}</b>
          </div>
        ))}
        {targets.length > 200 && <div className="dlg-hint">and {targets.length - 200} more</div>}
      </div>
      <button className="dlg-go" disabled={!ready} onClick={run}>
        Rename {targets.length} layer{targets.length === 1 ? '' : 's'}
      </button>
    </div>
  );
}
