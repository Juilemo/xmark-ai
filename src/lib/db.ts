import type { Bookmark, ClassificationRule, Folder } from './types.ts';

const DB_NAME = 'xmark_ai_db';
const DB_VERSION = 1;

const STORE_BOOKMARKS = 'bookmarks';
const STORE_FOLDERS = 'folders';
const STORE_RULES = 'rules';
const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;
const channel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('xmark_ai_sync') : null;

export function notifyDbChanged(scope: 'bookmarks' | 'folders' | 'rules' | 'all' = 'all'): void {
  try {
    channel?.postMessage({ type: 'DB_UPDATED', scope, ts: Date.now() });
  } catch {
    // ignore
  }
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'DB_UPDATED', scope, ts: Date.now() }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function subscribeDbChanges(
  handler: (scope: 'bookmarks' | 'folders' | 'rules' | 'all') => void,
): () => void {
  const onBc = (e: MessageEvent) => {
    if (e.data?.type === 'DB_UPDATED') handler(e.data.scope || 'all');
  };
  channel?.addEventListener('message', onBc);

  const onRuntime = (msg: { type?: string; scope?: 'bookmarks' | 'folders' | 'rules' | 'all' }) => {
    if (msg?.type === 'DB_UPDATED') handler(msg.scope || 'all');
  };
  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener(onRuntime);
  }
  return () => {
    channel?.removeEventListener('message', onBc);
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.removeListener(onRuntime);
    }
  };
}

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
        const bm = db.createObjectStore(STORE_BOOKMARKS, { keyPath: 'id' });
        bm.createIndex('folderId', 'folderId', { unique: false });
        bm.createIndex('bookmarkedAt', 'bookmarkedAt', { unique: false });
        bm.createIndex('aiStatus', 'aiStatus', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        const fl = db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        fl.createIndex('sortOrder', 'sortOrder', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_RULES)) {
        db.createObjectStore(STORE_RULES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---------- Bookmarks ----------

export async function getAllBookmarks(): Promise<Bookmark[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKMARKS, 'readonly');
  const items = await reqToPromise<Bookmark[]>(tx.objectStore(STORE_BOOKMARKS).getAll());
  items.sort((a, b) => (b.bookmarkedAt || b.syncedAt || 0) - (a.bookmarkedAt || a.syncedAt || 0));
  return items;
}

export async function upsertBookmarks(
  incoming: Bookmark[],
  options?: { preserveUserFields?: boolean; notify?: boolean },
): Promise<{ added: number; updated: number; total: number }> {
  const preserve = options?.preserveUserFields !== false;
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  const store = tx.objectStore(STORE_BOOKMARKS);

  let added = 0;
  let updated = 0;

  for (const item of incoming) {
    if (!item.id) continue;
    const existing = await reqToPromise<Bookmark | undefined>(store.get(item.id));
    if (!existing) {
      store.put(item);
      added++;
    } else {
      const merged: Bookmark = preserve
        ? {
            ...existing,
            // Refresh tweet text/media/metrics if incoming is richer
            text: item.text && item.text.length >= existing.text.length ? item.text : existing.text,
            articleTitle: item.articleTitle || existing.articleTitle,
            isNoteTweet: item.isNoteTweet || existing.isNoteTweet,
            quoted: item.quoted || existing.quoted,
            media: item.media?.length ? item.media : existing.media,
            links: item.links?.length ? item.links : existing.links,
            hashtags: item.hashtags?.length ? item.hashtags : existing.hashtags,
            metrics: {
              likes: Math.max(existing.metrics?.likes || 0, item.metrics?.likes || 0),
              retweets: Math.max(existing.metrics?.retweets || 0, item.metrics?.retweets || 0),
              replies: Math.max(existing.metrics?.replies || 0, item.metrics?.replies || 0),
              bookmarks: Math.max(existing.metrics?.bookmarks || 0, item.metrics?.bookmarks || 0),
              views: Math.max(existing.metrics?.views || 0, item.metrics?.views || 0) || undefined,
            },
            authorAvatar: item.authorAvatar || existing.authorAvatar,
            authorName: item.authorName || existing.authorName,
            authorVerified: item.authorVerified ?? existing.authorVerified,
            nativeFolder: item.nativeFolder || existing.nativeFolder,
            syncedAt: Date.now(),
          }
        : { ...existing, ...item };
      store.put(merged);
      updated++;
    }
  }

  const total = await reqToPromise<number>(store.count());
  await txDone(tx);
  if (options?.notify !== false && (added > 0 || updated > 0)) {
    notifyDbChanged('bookmarks');
  }
  return { added, updated, total };
}

export async function putBookmarksDirect(
  items: Bookmark[],
  notify = true,
): Promise<void> {
  if (!items.length) return;
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  const store = tx.objectStore(STORE_BOOKMARKS);
  for (const item of items) {
    store.put(item);
  }
  await txDone(tx);
  if (notify) notifyDbChanged('bookmarks');
}

export async function updateBookmark(
  id: string,
  patch: Partial<Bookmark>,
  notify = true,
): Promise<Bookmark | undefined> {
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  const store = tx.objectStore(STORE_BOOKMARKS);
  const existing = await reqToPromise<Bookmark | undefined>(store.get(id));
  if (!existing) {
    await txDone(tx);
    return undefined;
  }
  const next: Bookmark = { ...existing, ...patch };
  store.put(next);
  await txDone(tx);
  if (notify) notifyDbChanged('bookmarks');
  return next;
}

export async function deleteBookmarks(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDB();
  const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
  const store = tx.objectStore(STORE_BOOKMARKS);
  for (const id of ids) store.delete(id);
  await txDone(tx);
  notifyDbChanged('bookmarks');
}

export async function getBookmarkCounts(): Promise<{
  total: number;
  uncategorized: number;
  staged: number;
  folders: number;
}> {
  const [bookmarks, folders] = await Promise.all([getAllBookmarks(), getAllFolders()]);
  let uncategorized = 0;
  let staged = 0;
  for (const b of bookmarks) {
    if (!b.folderId) uncategorized++;
    if (b.aiStatus === 'staged' && b.proposal) staged++;
  }
  return { total: bookmarks.length, uncategorized, staged, folders: folders.length };
}

// ---------- Folders ----------

export async function getAllFolders(): Promise<Folder[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_FOLDERS, 'readonly');
  const folders = await reqToPromise<Folder[]>(tx.objectStore(STORE_FOLDERS).getAll());
  folders.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
  return folders;
}

export async function putFolder(folder: Folder, notify = true): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  tx.objectStore(STORE_FOLDERS).put(folder);
  await txDone(tx);
  if (notify) notifyDbChanged('folders');
}

export async function putFolders(folders: Folder[], notify = true): Promise<void> {
  if (!folders.length) return;
  const db = await openDB();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  const store = tx.objectStore(STORE_FOLDERS);
  for (const f of folders) store.put(f);
  await txDone(tx);
  if (notify) notifyDbChanged('folders');
}

export async function deleteFolderAndUnassign(folderId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_FOLDERS, STORE_BOOKMARKS], 'readwrite');
  tx.objectStore(STORE_FOLDERS).delete(folderId);
  const bmStore = tx.objectStore(STORE_BOOKMARKS);
  const all = await reqToPromise<Bookmark[]>(bmStore.getAll());
  for (const b of all) {
    if (b.folderId === folderId) {
      bmStore.put({ ...b, folderId: null, aiStatus: b.aiStatus === 'categorized' ? 'none' : b.aiStatus });
    }
  }
  await txDone(tx);
  notifyDbChanged('all');
}

export async function mergeFolders(sourceIds: string[], targetId: string): Promise<void> {
  const srcSet = new Set(sourceIds.filter((id) => id !== targetId));
  if (!srcSet.size) return;
  const db = await openDB();
  const tx = db.transaction([STORE_FOLDERS, STORE_BOOKMARKS], 'readwrite');
  const folderStore = tx.objectStore(STORE_FOLDERS);
  for (const id of srcSet) folderStore.delete(id);

  const bmStore = tx.objectStore(STORE_BOOKMARKS);
  const all = await reqToPromise<Bookmark[]>(bmStore.getAll());
  for (const b of all) {
    let changed = false;
    const next = { ...b };
    if (b.folderId && srcSet.has(b.folderId)) {
      next.folderId = targetId;
      changed = true;
    }
    if (b.proposal?.suggestedFolderId && srcSet.has(b.proposal.suggestedFolderId)) {
      next.proposal = { ...b.proposal, suggestedFolderId: targetId, isNewFolder: false };
      changed = true;
    }
    if (changed) bmStore.put(next);
  }
  await txDone(tx);
  notifyDbChanged('all');
}

// ---------- Rules ----------

export async function getAllRules(): Promise<ClassificationRule[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_RULES, 'readonly');
  const rules = await reqToPromise<ClassificationRule[]>(tx.objectStore(STORE_RULES).getAll());
  rules.sort((a, b) => a.createdAt - b.createdAt);
  return rules;
}

export async function putRule(rule: ClassificationRule): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_RULES, 'readwrite');
  tx.objectStore(STORE_RULES).put(rule);
  await txDone(tx);
  notifyDbChanged('rules');
}

export async function deleteRule(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_RULES, 'readwrite');
  tx.objectStore(STORE_RULES).delete(id);
  await txDone(tx);
  notifyDbChanged('rules');
}

// ---------- Meta ----------

export async function getMeta<T = unknown>(key: string): Promise<T | undefined> {
  const db = await openDB();
  const tx = db.transaction(STORE_META, 'readonly');
  const row = await reqToPromise<{ key: string; value: T } | undefined>(
    tx.objectStore(STORE_META).get(key),
  );
  return row?.value;
}

export async function setMeta<T = unknown>(key: string, value: T): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_META, 'readwrite');
  tx.objectStore(STORE_META).put({ key, value });
  await txDone(tx);
}

export async function clearAllData(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_BOOKMARKS, STORE_FOLDERS, STORE_RULES, STORE_META], 'readwrite');
  tx.objectStore(STORE_BOOKMARKS).clear();
  tx.objectStore(STORE_FOLDERS).clear();
  tx.objectStore(STORE_RULES).clear();
  tx.objectStore(STORE_META).clear();
  await txDone(tx);
  notifyDbChanged('all');
}
