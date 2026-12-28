// Version history: earlier versions of this design, with a Restore button. Left the versions by day, right the chosen
// one: its picture, what is different now, and what can be done with it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { History as HistoryIcon, Image as ImageIcon } from 'lucide-react';
import { useStore } from '../editor/store';
import { forgetVersion, historyClient, restoreVersion } from '../editor/history';
import { REASONS, describeDiff, diffDocs, titleOf, type DocDiff, type Version } from '../editor/historyCore';
import '../styles/history.css';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
function dayOf(t: number): string {
  const d = new Date(t);
  const now = new Date();
  if (sameDay(d, now)) return 'Today';
  if (sameDay(d, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** A version's picture, asked for when it scrolls into view (there can be two hundred), or a plain placeholder. */
function Picture({ v, alt, cache }: { v: Version; alt: string; cache: Map<string, string> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | undefined>();
  useEffect(() => {
    setSrc(cache.get(v.id));
    if (!v.pic || cache.has(v.id)) return;
    let gone = false;
    const io = new IntersectionObserver(seen => {
      if (!seen.some(e => e.isIntersecting)) return;
      io.disconnect();
      historyClient()
        .picture(v.id)
        .then(p => {
          if (!p) return;
          cache.set(v.id, p);
          if (!gone) setSrc(p);
        })
        .catch(() => undefined);
    });
    io.observe(ref.current!);
    return () => {
      gone = true;
      io.disconnect();
    };
  }, [v.id, v.pic, cache]);
  return (
    <span className="vh-pic" ref={ref}>
      {src ? <img src={src} alt={alt} draggable={false} /> : <ImageIcon aria-hidden />}
    </span>
  );
}

export function VersionHistory() {
  const doc = useStore(s => s.doc);
  /** The file's text is not a design right now (cut off, merge markers): nothing to compare with, but a way back. */
  const broken = useStore(s => !!(s as any).loadError);
  const [list, setList] = useState<Version[] | null>(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [diff, setDiff] = useState<DocDiff | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pictures] = useState(() => new Map<string, string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      forgetVersion();
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const l = await historyClient().list();
      if (!alive.current) return;
      setList(l);
      setError('');
      // Chosen by name, not "the newest one": a version arriving meanwhile must not move the selection.
      setChosen(c => (l.some(x => x.id === c) ? c : (l[0]?.id ?? null)));
    } catch (e) {
      if (alive.current) setError(message(e));
    }
  }, []);
  // An AI may be working behind this window: read the list again once the design has come to rest.
  const loaded = useRef(false);
  useEffect(() => {
    const t = setTimeout(load, loaded.current ? 700 : 0);
    loaded.current = true;
    return () => clearTimeout(t);
  }, [doc, broken, load]);

  const v = list?.find(x => x.id === chosen) ?? list?.[0];
  const id = v?.id;
  useEffect(() => {
    setNaming(null);
    setDeleting(false);
    setError('');
    setDiff(null);
  }, [id]);
  // Reading a version of a big design takes a moment: only for the one the user stops at.
  useEffect(() => {
    if (!id || !doc || broken) return;
    let gone = false;
    const t = setTimeout(async () => {
      try {
        const old = await historyClient().doc(id);
        if (!gone) setDiff(diffDocs(old, doc));
      } catch (e) {
        if (!gone) setError(message(e));
      }
    }, 150);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [id, doc, broken]);

  /** Runs one action with the buttons off, shows what went wrong, and reads the list again. */
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      if (alive.current) setError(message(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const keepNow = () =>
    act(async () => {
      const kept = await historyClient().keepNow(newName.trim() || undefined);
      setNewName('');
      if (kept) setChosen(kept.id);
    });
  const restore = (x: Version) =>
    act(async () => {
      await restoreVersion(x.id);
      useStore.setState({ modal: null });
      useStore.getState().notify(`Restored: ${dayOf(x.t)}, ${timeOf(x.t)}. Ctrl+Z takes it back.`);
    });
  const rename = (x: Version) =>
    act(async () => {
      await historyClient().rename(x.id, (naming ?? '').trim());
      setNaming(null);
    });
  const remove = (x: Version) =>
    act(async () => {
      // The one below it takes its place.
      const i = list!.indexOf(x);
      await historyClient().remove(x.id);
      setChosen((list![i + 1] ?? list![i - 1])?.id ?? null);
    });

  const words = !broken && diff ? describeDiff(diff) : null;
  const saveNow = (
    <form
      className="vh-now"
      onKeyDown={e => e.key !== 'Escape' && e.stopPropagation()}
      onSubmit={e => {
        e.preventDefault();
        if (!busy) void keepNow();
      }}
    >
      <input className="text-input" aria-label="Name for the new version (optional)" placeholder="Name (optional)" maxLength={80} value={newName} onChange={e => setNewName(e.target.value)} />
      <button className="rp-btn" type="submit" disabled={busy}>
        Save a version now
      </button>
    </form>
  );
  const note = <p className="vh-note">Versions stay on this computer, outside your project. All are kept for a day, then one an hour for a week, then one a day. Named ones and ones you save yourself stay until you delete them.</p>;

  if (!list)
    return (
      <div className="vh-empty">
        {error ? (
          <>
            <p className="vh-error" role="alert">
              The versions can't be read: {error}
            </p>
            <button className="rp-btn" disabled={busy} onClick={() => void act(async () => undefined)}>
              Try again
            </button>
          </>
        ) : (
          'Loading…'
        )}
      </div>
    );
  if (!v)
    return (
      <div className="vh-empty">
        <HistoryIcon aria-hidden />
        <b>No earlier versions yet</b>
        <p>One is kept by itself before an AI changes your design, when you save, and about every 10 minutes while you work. You can also save one yourself.</p>
        {saveNow}
        {error && <p className="vh-error" role="alert">{error}</p>}
      </div>
    );

  let day = '';
  return (
    <div className="vh">
      <div className="vh-side">
        {saveNow}
        <div className="vh-list" role="group" aria-label="Versions, newest first">
          {list.map(x => {
            const d = dayOf(x.t);
            const head = d !== day;
            day = d;
            return (
              <React.Fragment key={x.id}>
                {head && <h3 className="vh-day">{d}</h3>}
                <button className={'vh-item' + (x === v ? ' on' : '')} aria-pressed={x === v} onClick={() => setChosen(x.id)}>
                  <Picture v={x} alt="" cache={pictures} />
                  <span className="vh-what">
                    <b>{titleOf(x)}</b>
                    <span>
                      {timeOf(x.t)}
                      {x.name && x.reason !== 'manual' ? `, ${REASONS[x.reason]}` : ''}
                    </span>
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      <div className="vh-main">
        <div className="vh-big">
          <Picture v={v} alt={v.pic ? `${v.pic} in this version` : ''} cache={pictures} />
          {!v.pic && <span className="vh-nopic">No picture of this version</span>}
        </div>
        <div className="vh-about">
          <h3>{titleOf(v)}</h3>
          <p>
            {dayOf(v.t)}, {timeOf(v.t)}
            {v.pic ? `. The picture shows ${v.pic}.` : ''}
          </p>
          <p className="vh-diff" aria-live="polite">
            {error ? '' : broken ? "The file can't be read as a design right now. Restoring puts this version in its place; the text it has now is kept as a version too." : !diff ? 'Comparing with your design now…' : words ? `Since then: ${words}.` : 'The same as your design now.'}
            {!broken && diff && diff.places.length > 0 && <span> In {diff.places.length > 4 ? `${diff.places.slice(0, 3).join(', ')} and ${diff.places.length - 3} more` : diff.places.join(', ')}.</span>}
          </p>
          {error && <p className="vh-error" role="alert">{error}</p>}
        </div>
        {naming !== null ? (
          <form
            className="vh-actions"
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Escape') (e.stopPropagation(), setNaming(null)); // not also the dialog
            }}
            onSubmit={e => {
              e.preventDefault();
              void rename(v);
            }}
          >
            <input className="text-input" autoFocus aria-label="Name of this version" placeholder="A name keeps this version for good" maxLength={80} value={naming} onChange={e => setNaming(e.target.value)} />
            <button className="rp-btn" type="submit" disabled={busy}>
              Save name
            </button>
            <button className="rp-btn" type="button" onClick={() => setNaming(null)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="vh-actions">
            <button className="rp-btn primary" disabled={busy || words === ''} onClick={() => void restore(v)}>
              Restore
            </button>
            <button className="rp-btn" disabled={busy} onClick={() => void act(() => historyClient().openCopy(v))}>
              Open a copy
            </button>
            <button className="rp-btn" disabled={busy} onClick={() => setNaming(v.name ?? '')}>
              {v.name ? 'Rename' : 'Name and keep'}
            </button>
            <button className={'rp-btn' + (deleting ? ' vh-sure' : '')} disabled={busy} onClick={() => (deleting ? void remove(v) : setDeleting(true))} onBlur={() => setDeleting(false)}>
              {deleting ? 'Delete for good?' : 'Delete'}
            </button>
          </div>
        )}
        <p className="vh-note">Restoring keeps your design as it is now as a version too, so you can always come back.</p>
        {note}
      </div>
    </div>
  );
}
