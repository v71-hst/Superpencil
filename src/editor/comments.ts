// Canvas comments: pinned threads stored in the document (`comments`), readable and answerable by MCP agents.
import { useStore } from './store';
import { currentTree } from './tree';
import { worldRectOf } from './ops';
import { allIds, newId } from '../model/doc';
import type { PenDoc } from '../model/types';

/** `note`: the user wrote it for themselves; it is not work for the AI. */
export type CommentMsg = { author: 'user' | 'agent'; name?: string; text: string; t: number; note?: true };
/** Pinned at world (x, y); when `node` is set the pin follows that node (dx/dy from its top-left). */
export type PenComment = { id: string; node?: string; dx?: number; dy?: number; /** Other layers it is about. */ also?: string[]; x: number; y: number; messages: CommentMsg[]; resolved?: boolean };

export function commentsOf(doc: PenDoc | null): PenComment[] {
  return Array.isArray(doc?.comments) ? (doc!.comments as PenComment[]) : [];
}

/** Where a pin is drawn now (follows its node if that still exists). */
export function commentPos(c: PenComment): { x: number; y: number } {
  if (c.node && currentTree()?.byKey.has(c.node)) {
    const r = worldRectOf(c.node);
    if (r) return { x: r.x + (c.dx ?? 0), y: r.y + (c.dy ?? 0) };
  }
  return { x: c.x, y: c.y };
}

export function addComment(at: { x: number; y: number }, node: string | null, also: string[] = []): string {
  const r = node ? worldRectOf(node) : null;
  let id = '';
  useStore.getState().edit(d => {
    id = 'c' + newId(allIds(d));
    const list = ((d as any).comments ??= []) as PenComment[];
    list.push({ id, ...(node && r ? { node, dx: Math.round(at.x - r.x), dy: Math.round(at.y - r.y) } : {}), ...(also.length ? { also } : {}), x: Math.round(at.x), y: Math.round(at.y), messages: [] });
  });
  return id;
}

function update(id: string, fn: (c: PenComment, list: PenComment[]) => void) {
  useStore.getState().edit(d => {
    const list = commentsOf(d);
    const c = list.find(x => x.id === id);
    if (c) fn(c, list);
  });
}

export function postMessage(id: string, msg: CommentMsg) {
  update(id, c => {
    c.messages.push(msg);
    if (msg.author === 'user') c.resolved = false;
  });
}

export function setResolved(id: string, resolved: boolean) {
  update(id, c => {
    if (resolved) c.resolved = true;
    else delete c.resolved;
  });
}

export function deleteComment(id: string) {
  useStore.getState().edit(d => {
    const list = commentsOf(d);
    const i = list.findIndex(x => x.id === id);
    if (i >= 0) list.splice(i, 1);
    if (!list.length) delete (d as any).comments;
  });
}

/** Comments with no messages are drafts the user abandoned. */
export function dropIfEmpty(id: string) {
  const c = commentsOf(useStore.getState().doc).find(x => x.id === id);
  if (c && !c.messages.length) deleteComment(id);
}

/** What the user has asked since the agent last answered, without notes to self. */
export function askedIn(c: PenComment): CommentMsg[] {
  const last = c.messages.map(m => m.author).lastIndexOf('agent');
  return c.messages.slice(last + 1).filter(m => !m.note);
}

/** Open threads where the user is waiting for something: work for the agent. */
export function openForAgent(doc: PenDoc | null) {
  return commentsOf(doc).filter(c => !c.resolved && askedIn(c).length > 0);
}

// Messages sent to Claude from this editor. Only these are handed to a chat by themselves (with the next message, or
// while it waits for them): a design from someone else can hold comments too, and those must not reach a chat unasked.
const SENT = 'pen.sentComments';
/** This session's, in case nothing can be stored. */
const here = new Set<string>();
function sentMarks(): Set<string> {
  try {
    // Read each time: other open designs add theirs.
    const v = JSON.parse(localStorage.getItem(SENT) ?? '[]');
    return new Set([...(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []), ...here]);
  } catch {
    return new Set(here);
  }
}
/** One message, with what it says: other words under the same id are not what was sent. */
const mark = (c: PenComment, m: CommentMsg) => `${c.id}:${m.t}:${m.text}`;

export function sendToClaude(id: string, text: string) {
  const t = Date.now();
  postMessage(id, { author: 'user', text, t });
  const c = commentsOf(useStore.getState().doc).find(x => x.id === id);
  if (!c) return;
  here.add(mark(c, { author: 'user', text, t }));
  try {
    localStorage.setItem(SENT, JSON.stringify([...sentMarks()].slice(-300)));
  } catch {
    /* remembered for this session */
  }
}

/** The messages of a thread that wait for an answer and were sent from here. */
export function sentIn(c: PenComment, marks = sentMarks()): CommentMsg[] {
  return c.resolved ? [] : askedIn(c).filter(m => marks.has(mark(c, m)));
}

/** What a chat is told by itself: which threads, on which layers, and the user's own words, nothing else of the file. */
export function sentToClaude(doc: PenDoc | null): { id: string; node_ids: string[]; text: string }[] {
  const marks = sentMarks();
  const plainId = (x: unknown): x is string => typeof x === 'string' && /^[\w:./-]{1,160}$/.test(x);
  return commentsOf(doc).flatMap(c => {
    const said = sentIn(c, marks);
    return said.length && plainId(c.id) ? [{ id: c.id, node_ids: [c.node, ...(c.also ?? [])].filter(plainId), text: said.map(m => m.text).join('\n') }] : [];
  });
}

/** Opens a comment on these layers to write to Claude in: the user's own thread on that layer, or a new one. */
export function askAbout(keys: string[]) {
  const s = useStore.getState();
  const tree = currentTree();
  const on = keys.filter(k => tree?.byKey.has(k));
  if (!on.length) return s.notify('Select a layer first');
  const marks = sentMarks();
  const old = on.length === 1 ? commentsOf(s.doc).find(c => c.node === on[0] && !c.also?.length && sentIn(c, marks).length > 0 && sentIn(c, marks).length === askedIn(c).length) : undefined;
  const r = worldRectOf(on[0]);
  if (!old && !r) return s.notify('Show the layer first: it is hidden');
  const id = old?.id ?? addComment({ x: r!.x + r!.w, y: r!.y }, on[0], on.slice(1));
  useStore.setState({ openComment: id, tool: 'select' });
}
