import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';

import { base64ToBytes, bytesToBase64 } from '@/lib/base64';
import type { Peer, SyncResult } from '@/lib/types';

export type SaveState = 'saved' | 'saving' | 'offline' | 'error';

interface Handlers {
  onSaveState: (state: SaveState, message?: string) => void;
  onSync: (result: SyncResult) => void;
  onPeers: (peers: Peer[]) => void;
  onLostAccess: (reason: 'removed' | 'signed-out') => void;
}

const SEND_DELAY_MS = 120;
const POLL_WITH_OTHERS_MS = 600;
const POLL_ALONE_MS = 2_500;
const POLL_HIDDEN_MS = 8_000;
const RETRY_MS = 3_000;
const KEEPALIVE_LIMIT = 60_000;

/**
 * Connects a Yjs document to `/api/documents/:id/sync`. It uses short requests instead of a
 * WebSocket so the app can run on serverless hosting without a separate realtime service.
 */
export class LiveProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);

  private pending: Uint8Array[] = [];
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<boolean> | null = null;
  private stopped = false;
  private hasPeers = false;
  private peersKey = '';

  constructor(
    private readonly docId: string,
    private readonly canEdit: boolean,
    private readonly handlers: Handlers,
  ) {
    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwareness);
    document.addEventListener('visibilitychange', this.handleVisibility);
    void this.sync();
  }

  get hasUnsavedChanges(): boolean {
    return this.pending.length > 0;
  }

  /** Resolves to true once everything typed so far is on the server. */
  async flush(): Promise<boolean> {
    if (this.inFlight) await this.inFlight;
    if (this.pending.length === 0) return true;
    return this.sync();
  }

  /** Last chance to save when the page is closing or the editor is being taken down. */
  sendFinal(): void {
    if (this.stopped) return;
    const body = this.buildBody(this.pending, true);
    void fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: body.length < KEEPALIVE_LIMIT,
    }).catch(() => {});
  }

  destroy(): void {
    this.sendFinal();
    this.stop();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private get url() {
    return `/api/documents/${this.docId}/sync`;
  }

  private stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwareness);
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || !this.canEdit) return;
    this.pending.push(update);
    this.handlers.onSaveState('saving');
    this.schedule(SEND_DELAY_MS);
  };

  private handleAwareness = (_changes: unknown, origin: unknown) => {
    if (origin === 'local' && this.hasPeers) this.schedule(SEND_DELAY_MS);
  };

  private handleVisibility = () => {
    if (!document.hidden) this.schedule(0);
  };

  private schedule(delay: number): void {
    // A sync in progress picks the next delay itself when it finishes.
    if (this.stopped || this.inFlight) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), delay);
  }

  private buildBody(updates: Uint8Array[], leaving = false): string {
    return JSON.stringify({
      since: this.seq,
      clientId: this.doc.clientID,
      cursor: (this.awareness.getLocalState()?.cursor as unknown) ?? null,
      ...(updates.length > 0 ? { update: bytesToBase64(Y.mergeUpdates(updates)) } : {}),
      ...(leaving ? { leaving: true } : {}),
    });
  }

  private sync(): Promise<boolean> {
    if (this.stopped) return Promise.resolve(false);
    if (this.inFlight) return this.inFlight;
    if (this.timer) clearTimeout(this.timer);
    let nextDelay = RETRY_MS;
    this.inFlight = this.exchange()
      .then((delay) => {
        nextDelay = delay;
        return this.pending.length === 0;
      })
      .finally(() => {
        this.inFlight = null;
        this.schedule(nextDelay);
      });
    return this.inFlight;
  }

  private async exchange(): Promise<number> {
    // Updates stay in `pending` until the server confirms them, so a failed request loses nothing.
    const sending = this.pending.slice();
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: this.buildBody(sending),
      });
    } catch {
      if (!this.stopped) this.handlers.onSaveState('offline');
      return RETRY_MS;
    }
    if (this.stopped) return RETRY_MS;

    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (response.status === 401 || response.status === 404) {
        this.stop();
        this.handlers.onLostAccess(response.status === 401 ? 'signed-out' : 'removed');
      } else if (response.status === 403) {
        // Changed to view-only while editing. The page reloads in its read-only form.
        this.stop();
        window.location.reload();
      } else {
        this.handlers.onSaveState(
          response.status < 500 ? 'error' : 'offline',
          data?.error ?? 'Your latest changes are not saved yet.',
        );
      }
      return RETRY_MS;
    }

    const result = (await response.json()) as SyncResult;
    if (this.stopped) return RETRY_MS;
    this.pending.splice(0, sending.length);
    this.doc.transact(() => {
      result.updates.forEach((update) => Y.applyUpdate(this.doc, base64ToBytes(update), this));
    }, this);
    this.seq = result.seq;
    this.applyPeers(result.peers);
    this.handlers.onSync(result);
    if (this.pending.length > 0) return SEND_DELAY_MS;
    this.handlers.onSaveState('saved');
    if (document.hidden) return POLL_HIDDEN_MS;
    return this.hasPeers ? POLL_WITH_OTHERS_MS : POLL_ALONE_MS;
  }

  /** Names and colours come from the server's session, so nobody can pose as someone else. */
  private applyPeers(peers: Peer[]): void {
    this.hasPeers = peers.length > 0;
    const { states, meta } = this.awareness;
    const now = Date.now();
    const incoming = new Map(peers.map((peer) => [peer.clientId, peer]));
    const added: number[] = [];
    const updated: number[] = [];
    const removed = [...states.keys()].filter((id) => id !== this.doc.clientID && !incoming.has(id));
    removed.forEach((id) => {
      states.delete(id);
      meta.delete(id);
    });
    incoming.forEach((peer, id) => {
      const state = { user: { id: peer.userId, name: peer.name, color: peer.color }, cursor: peer.cursor };
      const previous = states.get(id);
      if (!previous) added.push(id);
      else if (JSON.stringify(previous) !== JSON.stringify(state)) updated.push(id);
      states.set(id, state);
      meta.set(id, { clock: (meta.get(id)?.clock ?? 0) + 1, lastUpdated: now });
    });
    if (added.length + updated.length + removed.length > 0) {
      this.awareness.emit('change', [{ added, updated, removed }, 'remote']);
    }
    const key = JSON.stringify(peers.map(({ clientId, userId, typing }) => [clientId, userId, typing]));
    if (key !== this.peersKey) {
      this.peersKey = key;
      this.handlers.onPeers(peers);
    }
  }
}

