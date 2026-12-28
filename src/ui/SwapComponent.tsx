// Swap component: pick what the selected instances become. The current place, size and matching changes are kept.
import React, { useMemo, useState } from 'react';
import { Component, Search } from 'lucide-react';
import { selectedInstances, swapChoices, swapTo } from '../editor/swap';
import { useStore } from '../editor/store';
import { useTree } from '../editor/tree';
import { Thumb } from './LeftPanel';
import '../styles/dialogs.css';

export function SwapComponent() {
  const tree = useTree();
  const libraryVersion = useStore(s => s.assetVersion);
  const keys = useMemo(selectedInstances, []);
  const choices = useMemo(() => swapChoices(keys), [keys, tree, libraryVersion]);
  const [q, setQ] = useState('');
  const shown = choices.filter(c => `${c.name} ${c.from ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (id: string) => {
    useStore.setState({ modal: null });
    swapTo(keys, id);
  };
  if (!keys.length) return <div className="dlg-hint">Select a component instance on the canvas first.</div>;
  if (!choices.length) return <div className="dlg-hint">There is no other component to swap to. Select a layer and press Ctrl+Alt+K to make one.</div>;
  return (
    <div className="swap">
      <div className="search-box">
        <Search />
        <input
          autoFocus
          placeholder="Find a component"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') return;
            e.stopPropagation();
            if (e.key === 'Enter' && shown.length) pick(shown[0].id);
          }}
        />
      </div>
      <div className="dlg-hint">It stays where it is, with the size you gave it. Text you changed moves over where the new one has a match.</div>
      <div className="swap-grid">
        {shown.map(c => {
          const n = tree?.byKey.get(c.id);
          return (
            <button key={c.id} className="swap-item" title={c.from ? `${c.name}, from ${c.from}` : c.name} onClick={() => pick(c.id)}>
              <span className="swap-pic">{n ? <Thumb n={n} maxW={130} maxH={70} /> : <Component strokeWidth={1.5} />}</span>
              <span className="swap-name">{c.name}</span>
              {c.from && <span className="swap-from">{c.from}</span>}
            </button>
          );
        })}
      </div>
      {!shown.length && <div className="dlg-hint">No component is called that.</div>}
    </div>
  );
}
