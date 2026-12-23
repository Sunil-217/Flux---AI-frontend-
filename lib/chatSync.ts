/**
 * Keeps this tab's chats and the server's in step without either overwriting
 * work done in another tab or on another device: only chats changed or deleted
 * here are sent, and only chats untouched here are replaced by a refresh.
 */
import { getChats, patchChats } from '@/services/api';
import type { ChatSession } from '@/types';

// What the server is allowed to keep. A temporary chat goes up as an id-only
// stub: the server decides ownership of every per-chat action by finding the
// id in its list, so the id must exist there — but its messages, title and
// documents never leave the browser.
const forServer = (s: ChatSession): ChatSession =>
  s.temporary
    ? { id: s.id, title: 'Temporary chat', messages: [], temporary: true, createdAt: s.createdAt, updatedAt: s.updatedAt }
    : s;

const stamp = (s: ChatSession) => JSON.stringify(forServer(s));

export function createChatSync() {
  // id -> the version this tab last knew the server to have.
  const synced = new Map<string, string>();
  // One request at a time, so an older save can never land after a newer one.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };

  return {
    /** Record server copies this tab is now responsible for. */
    adopt(list: ChatSession[]) {
      for (const s of list) synced.set(s.id, JSON.stringify(s));
    },

    /** `alwaysSend`: a chat the caller is about to use, sent even if unchanged. */
    push(sessions: ChatSession[], alwaysSend?: string | null): Promise<void> {
      return enqueue(async () => {
        const upsert = sessions.filter((s) => s.id === alwaysSend || synced.get(s.id) !== stamp(s));
        const here = new Set(sessions.map((s) => s.id));
        const remove = [...synced.keys()].filter((id) => !here.has(id));
        if (!upsert.length && !remove.length) return;
        await patchChats(upsert.map(forServer), remove);
        for (const s of upsert) synced.set(s.id, stamp(s));
        for (const id of remove) synced.delete(id);
      });
    },

    /** Fetch the server's list and hand back how to fold it into the local one. */
    pull(
      current: () => ChatSession[],
      activeId: () => string | null,
      apply: (merge: (local: ChatSession[]) => ChatSession[]) => void
    ): Promise<void> {
      return enqueue(async () => {
        const remote = new Map((await getChats()).map((s) => [s.id, s]));
        const base = new Map(synced);
        const active = activeId();
        const untouched = (s: ChatSession) => base.get(s.id) === stamp(s);
        const isNew = (s: ChatSession, local: ChatSession[]) =>
          !base.has(s.id) && !s.temporary && (s.messages?.length ?? 0) > 0 && !local.some((l) => l.id === s.id);

        const merge = (local: ChatSession[]) => [
          ...[...remote.values()].filter((s) => isNew(s, local)),
          ...local.flatMap((s) => {
            if (s.temporary || !untouched(s)) return [s];
            const theirs = remote.get(s.id);
            if (!theirs) return s.id === active ? [s] : []; // deleted elsewhere
            return [JSON.stringify(theirs) === base.get(s.id) ? s : theirs];
          }),
        ];

        const local = current();
        for (const s of local) {
          if (s.temporary || !untouched(s)) continue;
          const theirs = remote.get(s.id);
          if (theirs) synced.set(s.id, JSON.stringify(theirs));
          else if (s.id !== active) synced.delete(s.id);
        }
        for (const s of remote.values()) if (isNew(s, local)) synced.set(s.id, JSON.stringify(s));
        apply(merge);
      });
    },
  };
}
