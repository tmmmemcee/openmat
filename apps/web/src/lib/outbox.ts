/**
 * Scoring taps are saved on this device first and sent to the server in the
 * background. If the gym Wi-Fi drops, scoring keeps working; taps sync when
 * the connection comes back. Each tap has its own id, so re-sending is safe.
 */
import { useEffect, useSyncExternalStore } from "react";
import { api } from "../api";

export interface OutboxItem {
  boutId: string;
  event: Record<string, unknown> & { id: string };
}

/** Why the server rejected queued taps and won't accept them yet. */
export interface BlockedInfo {
  /** Taps still waiting (the rejected batch plus anything behind it). */
  count: number;
  status: number;
  message: string;
  at: string;
  boutId: string;
}

const key = (slug: string) => `openmat:outbox:${slug}`;
const blockedKey = (slug: string) => `openmat:blocked:${slug}`;
const listeners = new Set<() => void>();
const memory = new Map<string, OutboxItem[]>();
const cache = new Map<string, OutboxItem[]>();
const blockedCache = new Map<string, BlockedInfo | null>();

function read(slug: string): OutboxItem[] {
  const cached = cache.get(slug);
  if (cached) return cached;
  let items: OutboxItem[] = memory.get(slug) ?? [];
  try {
    const raw = localStorage.getItem(key(slug));
    if (raw) items = JSON.parse(raw) as OutboxItem[];
  } catch {
    /* storage unavailable: memory only */
  }
  cache.set(slug, items);
  return items;
}

function write(slug: string, items: OutboxItem[]): void {
  cache.set(slug, items);
  memory.set(slug, items);
  try {
    localStorage.setItem(key(slug), JSON.stringify(items));
  } catch {
    /* memory only */
  }
  for (const l of listeners) l();
}

function readBlocked(slug: string): BlockedInfo | null {
  const cached = blockedCache.get(slug);
  if (cached !== undefined) return cached;
  let info: BlockedInfo | null = null;
  try {
    const raw = localStorage.getItem(blockedKey(slug));
    if (raw) info = JSON.parse(raw) as BlockedInfo;
  } catch {
    /* storage unavailable */
  }
  blockedCache.set(slug, info);
  return info;
}

function writeBlocked(slug: string, info: BlockedInfo | null): void {
  blockedCache.set(slug, info);
  try {
    if (info) localStorage.setItem(blockedKey(slug), JSON.stringify(info));
    else localStorage.removeItem(blockedKey(slug));
  } catch {
    /* memory only */
  }
  for (const l of listeners) l();
}

/** Random id that works even on plain http (no crypto.randomUUID). */
export function newEventId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `e${Date.now().toString(36)}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function enqueue(slug: string, boutId: string, event: Record<string, unknown>): OutboxItem {
  const item = { boutId, event: { ...event, id: (event.id as string) ?? newEventId(), at: new Date().toISOString() } };
  write(slug, [...read(slug), item]);
  void flush(slug);
  return item;
}

export function pendingFor(slug: string, boutId?: string): OutboxItem[] {
  const all = read(slug);
  return boutId ? all.filter((i) => i.boutId === boutId) : all;
}

let flushing = false;

/**
 * Send everything waiting, bout by bout, in order. Stops at the first failure
 * and tries again later. A batch the server rejects (4xx) is NOT dropped: it
 * stays queued and its rejection is recorded so the UI can show that taps are
 * missing from the official result instead of silently losing them.
 */
export async function flush(slug: string): Promise<boolean> {
  if (flushing) return false;
  flushing = true;
  try {
    for (;;) {
      const items = read(slug);
      if (!items.length) {
        writeBlocked(slug, null);
        return true;
      }
      const boutId = items[0]!.boutId;
      const batch = items.filter((i) => i.boutId === boutId).slice(0, 100);
      try {
        await api(`/events/${slug}/bouts/${boutId}/events`, { method: "POST", slug, body: { events: batch.map((b) => b.event) } });
      } catch (err) {
        const status = (err as { status?: number }).status ?? 0;
        // Offline or server hiccup: keep and retry.
        if (status === 0 || status >= 500) return false;
        // Rejected by the server (e.g. the link was reset mid-match). Keep the
        // batch queued — dropping it would lose scoring entries while the UI
        // still shows them — and tell the table what's wrong.
        console.error("Scoring events rejected", err);
        writeBlocked(slug, {
          count: read(slug).length,
          status,
          message: status === 403 ? "This station's link was reset or doesn't cover this mat. Ask the director for a new link." : (err as Error).message || `The server rejected these entries (HTTP ${status}).`,
          at: new Date().toISOString(),
          boutId,
        });
        return false;
      }
      writeBlocked(slug, null);
      const sent = new Set(batch.map((b) => b.event.id));
      write(slug, read(slug).filter((i) => !sent.has(i.event.id)));
    }
  } finally {
    flushing = false;
  }
}

/** Why queued taps are stuck (or null when everything is flowing). */
export function blockedInfo(slug: string): BlockedInfo | null {
  return readBlocked(slug);
}

/** Pending taps for this event, re-rendering as they change; keeps retrying in the background. */
export function useOutbox(slug: string): OutboxItem[] {
  const items = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => read(slug),
  );
  useEffect(() => {
    const retry = () => void flush(slug);
    const t = setInterval(retry, 4000);
    window.addEventListener("online", retry);
    retry();
    return () => {
      clearInterval(t);
      window.removeEventListener("online", retry);
    };
  }, [slug]);
  return items;
}

/** Re-rendering view of why taps are stuck, for banners. */
export function useBlockedInfo(slug: string): BlockedInfo | null {
  const info = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => readBlocked(slug),
  );
  useEffect(() => {
    const retry = () => void flush(slug);
    const t = setInterval(retry, 4000);
    window.addEventListener("online", retry);
    retry();
    return () => {
      clearInterval(t);
      window.removeEventListener("online", retry);
    };
  }, [slug]);
  return info;
}
