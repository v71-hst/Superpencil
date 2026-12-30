// The first-run guide: a small card offers it once, and it can be started again from the "…" menu, the start panel and
// Ctrl+P. It points at one part of the editor at a time and never blocks the canvas.
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inApp, inVsCode, post } from '../editor/host';
import { connectChat, useAppState } from '../app/state';
import { showPanel } from '../editor/chromeSpace';
import { useStore } from '../editor/store';
import '../styles/tour.css';

const SEEN = 'pen.tourSeen';
type Stage = 'off' | 'offer' | number;
let stage: Stage = 'off';
const listeners = new Set<() => void>();
const go = (s: Stage) => {
  stage = s;
  listeners.forEach(l => l());
};
const seen = () => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return true; // nothing can be remembered: asking every time would be worse than not asking
  }
};
const end = () => {
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    /* not remembered */
  }
  go('off');
};

export function startTour() {
  useStore.setState({ modal: null });
  go(0);
}

type Stop = { at?: string; side?: 'left' | 'right'; title: string; text: React.ReactNode; connect?: boolean };
const K = ({ children }: { children: string }) => <kbd>{children}</kbd>;

const STOPS: Stop[] = [
  {
    title: 'Moving around',
    text: (
      <>
        <K>Ctrl</K> + mouse wheel zooms to where you point. Hold <K>Space</K> and drag to move. Lost? <K>Shift</K> <K>1</K> shows everything.
      </>
    ),
  },
  { at: '.topbar .toolbar', title: 'Tools', text: <>Draw a frame for each screen, then add shapes and text. The tool you are using shows its name.</> },
  { at: '.left-panel', side: 'left', title: 'Layers', text: <>Everything in your design is listed here. Double-click a name to change it, and right-click for more. The tabs hold components and sections.</> },
  { at: '.right-panel, .side-toggle', side: 'right', title: 'Design panel', text: <>Select something and its colour, size and text settings show up here. With nothing selected, it suggests what to do next. Ctrl+Shift+\ hides or shows it.</> },
  { at: '[data-tour="more"]', title: 'More', text: <>Version history, every-device preview and Export everything are in this menu. If something goes wrong, version history can bring back an older copy.</> },
  {
    title: 'Work with Claude',
    text: (
      <>
        Right-click a layer and choose <b>Ask Claude to change this</b>, or press <K>Shift</K> <K>P</K> and drag a box to have something drawn. Then talk to Claude in its chat as usual.
      </>
    ),
    connect: true,
  },
];
const CARD_W = 320;

export function Tour() {
  const at = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => stage,
  );
  const open = useStore(s => !!s.doc);
  const busy = useStore(s => !!s.modal || s.presenting !== null);
  // Offered once a design is open. Browsers run by test scripts say so (webdriver) and are left alone.
  useEffect(() => {
    if (!open || stage !== 'off' || seen() || navigator.webdriver) return;
    const t = setTimeout(() => stage === 'off' && go('offer'), 1500);
    return () => clearTimeout(t);
  }, [open]);
  if (!open || busy || at === 'off') return null;
  if (at === 'offer')
    return (
      <div className="tour-offer" role="dialog" aria-label="Quick guide">
        <span>New to Superpencil? Take a one-minute look around.</span>
        <button className="rp-btn" onClick={end}>
          No thanks
        </button>
        <button className="rp-btn primary" onClick={() => go(0)}>
          Show me
        </button>
      </div>
    );
  return <Card key={at} index={at} />;
}

function Card({ index }: { index: number }) {
  const stop = STOPS[index];
  const last = index === STOPS.length - 1;
  const card = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [height, setHeight] = useState(180);
  const next = () => (last ? end() : go(index + 1));

  useLayoutEffect(() => {
    // A design panel the user has hidden stays hidden: the card points at the button that shows it.
    if (stop.side && (stop.side === 'left' || useStore.getState().rightOpen)) useStore.setState(s => showPanel(s, stop.side!, true));
    const measure = () => {
      const r = stop.at ? document.querySelector(stop.at)?.getBoundingClientRect() : null;
      setRect(r && r.width ? r : null);
      if (card.current) setHeight(card.current.offsetHeight);
    };
    measure();
    // Again once a panel that had to be opened has finished sliding in.
    const t = [60, 320].map(ms => setTimeout(measure, ms));
    window.addEventListener('resize', measure);
    return () => {
      t.forEach(clearTimeout);
      window.removeEventListener('resize', measure);
    };
  }, [stop]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable]')) return;
      const inCard = card.current?.contains(document.activeElement);
      // Everything but Escape belongs to the editor again after a click on the canvas.
      if (e.key === 'Escape') end();
      else if (!inCard) return;
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') go(Math.max(0, index - 1));
      else if (e.key === 'Enter') (document.activeElement as HTMLElement).click();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [index]);

  const w = Math.min(CARD_W, innerWidth - 24);
  let left = (innerWidth - w) / 2, top = (innerHeight - height) / 2;
  if (rect) {
    if (rect.height < innerHeight / 2) {
      left = rect.left + rect.width / 2 - w / 2;
      top = rect.bottom + 14;
    } else {
      left = rect.right + 14 + w <= innerWidth - 12 ? rect.right + 14 : rect.left - 14 - w;
      top = rect.top + 40;
    }
  }
  left = Math.max(12, Math.min(left, innerWidth - w - 12));
  top = Math.max(12, Math.min(top, innerHeight - height - 12));
  return (
    <>
      {rect && <div className="tour-ring" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} />}
      <div ref={card} className="tour-card" role="dialog" aria-label={stop.title} style={{ left, top, width: w }}>
        <div className="tour-title">{stop.title}</div>
        <div className="tour-text">{stop.text}</div>
        {stop.connect && inVsCode && (
          <button className="rp-btn" onClick={() => post({ type: 'registerMcp' })}>
            Connect Claude Code
          </button>
        )}
        {stop.connect && inApp && <ConnectClaude />}
        <div className="tour-foot">
          <span>
            {index + 1} of {STOPS.length}
          </span>
          {index > 0 && (
            <button className="rp-btn" onClick={() => go(index - 1)}>
              Back
            </button>
          )}
          {!last && (
            <button className="rp-btn" onClick={end}>
              Skip
            </button>
          )}
          <button className="rp-btn primary" autoFocus onClick={next}>
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </>
  );
}

/** In the app; nothing to press once Claude Code is connected. */
function ConnectClaude() {
  const chats = useAppState(s => s.state?.chats);
  const [busy, setBusy] = useState(false);
  if (!chats || chats.claudeCode === 'connected') return null;
  const connect = async () => {
    setBusy(true);
    const said = await connectChat('claude-code').catch(e => (e instanceof Error ? e.message : String(e)));
    setBusy(false);
    useStore.getState().notify(said);
  };
  return (
    <button className="rp-btn" disabled={busy} onClick={() => void connect()}>
      {busy ? 'Connecting…' : 'Connect Claude Code'}
    </button>
  );
}
