// The app's settings, and connecting AI chats (which the introduction uses too). What the editor has settings for already
// is set through the editor's own functions; nothing is kept twice.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { post } from '../editor/host';
import { setPerfMode } from '../editor/perf';
import { setZoomSettings, useZoomSettings } from '../editor/smoothZoom';
import { useStore } from '../editor/store';
import { CheckRow } from '../ui/common';
import { useStage } from './stage';
import { LookPicker } from './LookPicker';
import { UpdateAction, lookForUpdate, ownCopy, useNewer, useUpdateWords, wantsUpdates } from './Updates';
import { connectChat, refreshAppState, setSetting, useAppState, type ChatState, type ThemeChoice } from './state';

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const openPage = (url: string) => post({ type: 'openExternal', url });
const RELEASES = 'https://github.com/v71-hst/Superpencil/releases';
const NODE = 'https://nodejs.org/en/download';

let wanted: 'chats' | undefined;
/** Opens the settings, at a part of them if one is named. */
export function openSettings(at?: 'chats') {
  wanted = at;
  useAppState.setState({ settingsOpen: true });
}

/** Keeps Tab inside a dialog. */
export function keepFocus(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, a[href], [tabindex="0"]')].filter(x => !x.closest('[inert]'));
  const first = all[0], last = all[all.length - 1];
  if (!first) return;
  const el = document.activeElement;
  if (e.shiftKey ? el === first || !all.includes(el as HTMLElement) : el === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** A few choices of which one counts. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T, e: React.MouseEvent) => void }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} aria-pressed={value === o.value} onClick={e => onChange(o.value, e)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- AI chats ----------

export type ChatId = 'claude-code' | 'claude-desktop' | 'codex';
export const CHATS: { id: ChatId; key: 'claudeCode' | 'claudeDesktop' | 'codex'; name: string; what: string }[] = [
  { id: 'claude-code', key: 'claudeCode', name: 'Claude Code', what: 'In a terminal or an editor' },
  { id: 'claude-desktop', key: 'claudeDesktop', name: 'Claude app', what: 'The app for this computer' },
  { id: 'codex', key: 'codex', name: 'Codex', what: 'By OpenAI' },
];
export const STATES: Record<ChatState, string> = { connected: 'Connected', available: 'Not connected', missing: 'Not found on this computer' };

/** From plugin/README.md. */
export const T3 = 'T3 Code works through the Claude Code or Codex on this computer: connect that one.';

/** Connecting, and what came of it. `landed` is called when a chat has been connected. */
export function useConnect(landed?: (id: ChatId) => void) {
  const [busy, setBusy] = useState<ChatId | null>(null);
  const [answer, setAnswer] = useState<{ id: ChatId; text: string; bad: boolean } | null>(null);
  const connect = async (id: ChatId) => {
    if (busy) return;
    setBusy(id);
    setAnswer(null);
    try {
      const text = await connectChat(id);
      setAnswer({ id, text, bad: false });
      landed?.(id);
    } catch (e) {
      setAnswer({ id, text: said(e), bad: true });
    }
    setBusy(null);
  };
  return { busy, answer, connect };
}

export function ChatAnswer({ answer }: { answer: { text: string; bad: boolean } }) {
  return (
    <p className={'chat-answer' + (answer.bad ? ' bad' : '')} role={answer.bad ? 'alert' : 'status'}>
      {answer.text}
    </p>
  );
}

/** Chats start Superpencil's part with Node.js: without it none of them can. */
export function NodeMissing() {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    setBusy(true);
    await refreshAppState().catch(() => undefined);
    setBusy(false);
  };
  return (
    <div className="node-missing">
      <p>AI chats reach Superpencil through Node.js, version 18 or later, and it is not on this computer. Install it, then check again.</p>
      <div>
        <button className="app-btn small" onClick={() => openPage(NODE)}>
          Get Node.js
        </button>
        <button className="app-btn small" disabled={busy} onClick={again}>
          {busy ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </div>
  );
}

function Chats() {
  const chats = useAppState(s => s.state?.chats);
  const { busy, answer, connect } = useConnect();
  if (!chats) return null;
  return (
    <>
      <p className="set-help">A connected chat can open your designs, change them while you watch, and look at the result.</p>
      {!chats.node && <NodeMissing />}
      <p className="set-help">{T3}</p>
      <div className="set-chats">
        {CHATS.map(c => (
          <div key={c.id} className="set-chat">
            <div>
              <b>{c.name}</b>
              <span>{STATES[chats[c.key]]}</span>
            </div>
            {chats[c.key] === 'available' && (
              <button className="app-btn small" disabled={!chats.node || !!busy} onClick={() => connect(c.id)}>
                {busy === c.id ? 'Connecting…' : 'Connect'}
              </button>
            )}
            {answer?.id === c.id && <ChatAnswer answer={answer} />}
          </div>
        ))}
      </div>
    </>
  );
}

// ---------- updates ----------

function UpdateRows() {
  const state = useAppState(s => s.state);
  const update = useNewer();
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const words = useUpdateWords(update);
  if (!state) return null;
  const check = async () => {
    setBusy(true);
    setSaid('');
    try {
      if (!(await lookForUpdate(state))) setSaid('You have the newest version.');
    } catch {
      setSaid(ownCopy(state) ? 'The folder could not be read.' : 'GitHub could not be reached. Try again later.');
    }
    setBusy(false);
  };
  return (
    <>
      <Row label={update ? `Superpencil ${update.version} is out` : 'Updates'}>
        {update ? (
          <UpdateAction update={update} />
        ) : (
          <button className="app-btn small" disabled={busy} onClick={check}>
            {busy ? 'Checking…' : 'Check now'}
          </button>
        )}
      </Row>
      {(update ? words : said) && (
        <p className="set-help" role="status">
          {update ? words : said}
        </p>
      )}
      <CheckRow checked={wantsUpdates(state)} label="Tell me when there is a new version" onChange={v => void setSetting('updates', v).catch(() => undefined)} />
      {ownCopy(state) && <p className="set-help">This is your own copy: it gets new versions from this computer, not from GitHub.</p>}
    </>
  );
}

// ---------- the dialog ----------

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <span>{label}</span>
      {children}
    </div>
  );
}

export function Settings() {
  const open = useAppState(s => s.settingsOpen);
  return open ? <Dialog /> : null;
}

function Dialog() {
  const state = useAppState(s => s.state);
  const uiTheme = useStore(s => s.uiTheme);
  const perf = useStore(s => s.perfMode);
  const hasDoc = useStore(s => !!s.doc);
  const zoom = useZoomSettings();
  const box = useRef<HTMLDivElement>(null);
  const chats = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState('');
  const close = () => useAppState.setState({ settingsOpen: false });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (wanted === 'chats') {
      chats.current?.scrollIntoView?.({ block: 'start' });
      (chats.current?.querySelector<HTMLElement>('button:not(:disabled)') ?? box.current)?.focus();
    } else box.current?.focus();
    wanted = undefined;
    void refreshAppState().catch(() => undefined); // a chat may have been installed or connected elsewhere
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, []);

  const themeLost = (e: unknown) => setProblem(`The theme will be forgotten when you close the app. ${said(e)}`);
  const theme = (state?.settings.theme as ThemeChoice | undefined) ?? uiTheme;
  return (
    <div className="modal-backdrop" onPointerDown={e => e.target === e.currentTarget && close()}>
      <div className="modal app-settings" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} ref={box} onKeyDown={keepFocus}>
        <div className="modal-head">
          Settings
          <button className="icon-btn" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="modal-body">
          <section>
            <Row label="Theme">
              <Choice
                label="Theme"
                value={theme}
                options={[
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                  { value: 'system', label: 'Like the system' },
                ]}
                onChange={v => {
                  setProblem('');
                  setSetting('theme', v).catch(themeLost);
                }}
              />
            </Row>
            <LookPicker
              onPick={saving => {
                setProblem('');
                saving.catch(themeLost);
              }}
            />
            {problem && (
              <p className="chat-answer bad" role="alert">
                {problem}
              </p>
            )}
          </section>

          <section>
            <h3>Moving around</h3>
            <Row label="The mouse wheel">
              <Choice
                label="The mouse wheel"
                value={zoom.wheelZooms ? 'zoom' : 'move'}
                options={[
                  { value: 'move', label: 'Moves' },
                  { value: 'zoom', label: 'Zooms' },
                ]}
                onChange={v => setZoomSettings({ wheelZooms: v === 'zoom' })}
              />
            </Row>
            <Row label="Movement">
              <Choice
                label="Movement"
                value={zoom.classic ? 'classic' : 'smooth'}
                options={[
                  { value: 'smooth', label: 'Glides' },
                  { value: 'classic', label: 'Instant' },
                ]}
                onChange={v => setZoomSettings({ classic: v === 'classic' })}
              />
            </Row>
            <button
              className="app-link"
              onClick={() => {
                close();
                useStore.setState({ modal: 'settings' });
              }}
            >
              Speeds, steps and Roblox screens <ChevronRight />
            </button>
          </section>

          <section>
            <h3>Performance</h3>
            <CheckRow checked={perf} label="Performance mode" onChange={v => setPerfMode(v)} />
            <p className="set-help">For computers with 16 GB of memory or less. Screens you are not looking at are unloaded, and pictures are less sharp when you zoom out.</p>
          </section>

          <section ref={chats}>
            <h3>AI chats</h3>
            <Chats />
          </section>

          <section>
            <h3>About</h3>
            <Row label={state ? `Superpencil ${state.version}` : 'Superpencil'}>
              <button className="app-btn small" onClick={() => openPage(RELEASES)}>
                Releases on GitHub
              </button>
            </Row>
            <UpdateRows />
            {!!state?.page && <p className="set-help">Page from {new Date(state.page).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, loaded from ~/.pen-editor/app-page.</p>}
            {!hasDoc && (
              <button
                className="app-link"
                onClick={() => {
                  close();
                  useStage.setState({ replay: true });
                }}
              >
                Show the introduction again <ChevronRight />
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
