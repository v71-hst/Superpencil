// The way to the app's own side (Rust, app/desktop) when the editor runs in the Superpencil app; null anywhere else.
// It has the shape of VS Code's `acquireVsCodeApi()`, so src/editor/host.ts uses both alike: the same objects go out
// through `postMessage`, and what Rust says arrives as `message` events of the window. See docs/APP.md.
import { Channel, invoke } from '@tauri-apps/api/core';

const inTauri = () =>
  typeof window !== 'undefined' && typeof (window as any).__TAURI_INTERNALS__?.invoke === 'function' && typeof (globalThis as any).acquireVsCodeApi !== 'function';

/** Requests whose callers take any object for a yes: these hear `null` when Rust could not be asked. */
const PLAIN = new Set(['writeFile', 'styleClipboard', 'listDesigns', 'clipboardRead', 'clipboardWrite', 'copyAssets', 'recentPicture']);

const deliver = (data: any) => window.dispatchEvent(new MessageEvent('message', { data }));

let last: Promise<void> = Promise.resolve();
let connected = false;
let edits = 0;

/** Edits Rust may not have seen yet. */
export const editsOnTheWay = () => edits > 0;

const whole = (m: any) => JSON.parse(JSON.stringify(m), (_, v) => (typeof v === 'string' ? ((v as any).toWellFormed?.() ?? v) : v));

async function send(m: any) {
  try {
    if (!connected) {
      const channel = new Channel<any>();
      channel.onmessage = deliver;
      await invoke('host_connect', { channel });
      connected = true;
    }
    try {
      await invoke('host_message', { m });
    } catch {
      // Rust refuses text with half an emoji in it (a name cut short, say): once more without such halves.
      await invoke('host_message', { m: whole(m) });
    }
  } catch (e) {
    const error = e instanceof Error ? e.message : typeof e === 'string' ? e : 'the app did not answer';
    console.error('[superpencil]', m?.type, error);
    // Rust does not have this text: the next edit sends the whole design again.
    if (m?.type === 'edit') deliver({ type: 'editRefused' });
    // Nobody waits forever for an answer that cannot come.
    if (m?.id === undefined || m.type === 'mcpResult' || m.type === 'flushed') return;
    const plain = PLAIN.has(m.type) || (m.type === 'exportFolder' && (m.action === 'get' || m.action === 'pick'));
    deliver({ type: 'response', id: m.id, result: plain ? null : { error } });
  }
}

export const appApi: { postMessage(m: any): void } | null = inTauri()
  ? {
      /** One at a time and in order; a message that fails does not hold up the ones after it. */
      postMessage(m) {
        const edit = m?.type === 'edit';
        if (edit) edits++;
        last = last.then(() => send(m)).then(() => void (edit && edits--));
      },
    }
  : null;
