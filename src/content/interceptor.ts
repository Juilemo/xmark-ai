import { parseXBookmarkFolders, parseXBookmarkPage } from '../lib/x-parser.ts';

const CHANNEL = '__XMARK_AI_CAPTURE__';
const BOOKMARK_URL_RE =
  /\/graphql\/[^/]+\/(Bookmarks|BookmarksTimeline|BookmarkFolderTimeline|BookmarkSearchTimeline|BookmarkFoldersSlice)\b/i;

// Keep a tiny map of X native folder IDs -> names if BookmarkFoldersSlice passes by
const nativeFolderNames = new Map<string, string>();
let activeFolderId: string | null = null;

function trackActiveFolderFromLocation() {
  const m = location.pathname.match(/^\/i\/bookmarks\/(\d+)/);
  activeFolderId = m ? m[1] : null;
}

function getRetryAfterSec(resetHeader: string | null): number {
  if (resetHeader) {
    const num = Number(resetHeader);
    if (Number.isFinite(num) && num > 1_000_000_000) {
      const wait = Math.ceil(num - Date.now() / 1000) + 2;
      return Math.max(15, Math.min(240, wait));
    }
    if (Number.isFinite(num) && num > 0) {
      return Math.max(15, Math.min(240, Math.ceil(num)));
    }
  }
  return 60;
}

function handlePayload(url: string, data: any) {
  if (!data || typeof data !== 'object') return;
  trackActiveFolderFromLocation();

  if (/BookmarkFoldersSlice/i.test(url)) {
    const folders = parseXBookmarkFolders(data);
    for (const f of folders) nativeFolderNames.set(f.id, f.name);
    if (folders.length) {
      window.postMessage({ channel: CHANNEL, kind: 'folders', folders }, '*');
    }
    return;
  }

  // Try matching native folder name from URL variables if present
  let folderName = activeFolderId ? nativeFolderNames.get(activeFolderId) : undefined;
  if (!folderName) {
    try {
      const u = new URL(url, location.origin);
      const vars = u.searchParams.get('variables');
      if (vars) {
        const parsedVars = JSON.parse(vars);
        const colId = parsedVars?.bookmark_collection_id || parsedVars?.folder_id;
        if (colId && nativeFolderNames.has(String(colId))) {
          folderName = nativeFolderNames.get(String(colId));
        }
      }
    } catch {
      // ignore
    }
  }

  const page = parseXBookmarkPage(data, folderName);
  if (page.bookmarks.length > 0) {
    window.postMessage({ channel: CHANNEL, kind: 'bookmarks', bookmarks: page.bookmarks }, '*');
  }
  // Always emit page_meta (even on empty terminal pages) so the sync loop wakes immediately
  window.postMessage(
    {
      channel: CHANNEL,
      kind: 'page_meta',
      tweetCount: page.bookmarks.length,
      entryCount: page.entryCount,
      bottomCursor: page.bottomCursor,
      hasBottomCursor: page.hasBottomCursor,
    },
    '*',
  );
}

// Guard against double injection
const globalKey = '__xmark_ai_interceptor_installed__';
if (!(window as any)[globalKey]) {
  (window as any)[globalKey] = true;

  // Passive fetch observer (never modifies request or response)
  const origFetch = window.fetch;
  window.fetch = async function (...args: Parameters<typeof fetch>) {
    const response = await origFetch.apply(this, args);
    try {
      const rawUrl =
        typeof args[0] === 'string'
          ? args[0]
          : args[0] instanceof Request
            ? args[0].url
            : String(args[0] || '');
      if (BOOKMARK_URL_RE.test(rawUrl)) {
        if (response.status === 429) {
          const retryAfterSec = getRetryAfterSec(
            response.headers.get('x-rate-limit-reset') || response.headers.get('retry-after'),
          );
          window.postMessage({ channel: CHANNEL, kind: 'rate_limit', retryAfterSec }, '*');
        } else if (response.ok) {
          const clone = response.clone();
          clone
            .json()
            .then((json) => handlePayload(rawUrl, json))
            .catch(() => {});
        }
      }
    } catch {
      // never interfere with page
    }
    return response;
  };

  // Passive XMLHttpRequest observer
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: any[]) {
    (this as any).__xmark_url = typeof url === 'string' ? url : url.toString();
    return (origOpen as any).call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args: any[]) {
    const url: string = (this as any).__xmark_url || '';
    if (BOOKMARK_URL_RE.test(url)) {
      this.addEventListener('load', () => {
        try {
          if (this.status === 429) {
            const retryAfterSec = getRetryAfterSec(
              this.getResponseHeader('x-rate-limit-reset') || this.getResponseHeader('retry-after'),
            );
            window.postMessage({ channel: CHANNEL, kind: 'rate_limit', retryAfterSec }, '*');
            return;
          }
          if (this.status >= 200 && this.status < 300) {
            if (this.responseType === '' || this.responseType === 'text') {
              const json = JSON.parse(this.responseText);
              handlePayload(url, json);
            } else if (this.responseType === 'json' && this.response) {
              handlePayload(url, this.response);
            }
          }
        } catch {
          // ignore
        }
      });
    }
    return (origSend as any).apply(this, args);
  };
}
