import { getBookmarkCounts, setMeta, updateBookmark, upsertBookmarks } from '../lib/db.ts';
import type { Bookmark } from '../lib/types.ts';

async function refreshBadge() {
  try {
    const counts = await getBookmarkCounts();
    const badgeCount = counts.staged > 0 ? counts.staged : counts.uncategorized;
    const text = badgeCount > 0 ? (badgeCount > 999 ? '999+' : String(badgeCount)) : '';
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({
      color: counts.staged > 0 ? '#F59E0B' : '#4F46E5',
    });
  } catch {
    // ignore
  }
}

async function openOrFocusDashboard(hash?: string) {
  const baseUrl = chrome.runtime.getURL('dashboard.html');
  const targetUrl = hash ? `${baseUrl}#${hash}` : baseUrl;
  const tabs = await chrome.tabs.query({ url: `${baseUrl}*` });
  if (tabs.length > 0 && tabs[0].id != null) {
    await chrome.tabs.update(tabs[0].id, { active: true, url: targetUrl });
    if (tabs[0].windowId != null) {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: targetUrl });
}

chrome.runtime.onInstalled.addListener(() => {
  refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  refreshBadge();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'INGEST_BOOKMARKS') {
    const items = Array.isArray(msg.bookmarks) ? (msg.bookmarks as Bookmark[]) : [];
    (async () => {
      try {
        const res = await upsertBookmarks(items, { preserveUserFields: true, notify: true });
        await setMeta('lastSyncAt', Date.now());
        await refreshBadge();
        sendResponse({ ok: true, ...res });
      } catch (err: any) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  if (msg.type === 'GET_COUNTS') {
    getBookmarkCounts()
      .then((counts) => sendResponse({ ok: true, ...counts }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'OPEN_DASHBOARD') {
    openOrFocusDashboard(typeof msg.hash === 'string' ? msg.hash : undefined)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'OPEN_SIDEPANEL') {
    (async () => {
      try {
        const tabId = sender.tab?.id;
        if (tabId != null && chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ tabId });
        } else {
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (active?.id != null && chrome.sidePanel?.open) {
            await chrome.sidePanel.open({ tabId: active.id });
          }
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (msg.type === 'DB_UPDATED') {
    refreshBadge();
    return false;
  }

  if (msg.type === 'MARK_SYNCED_TO_X') {
    const tweetId = String(msg.tweetId || '');
    const folderName = String(msg.folderName || '');
    if (!tweetId || !folderName) {
      sendResponse({ ok: false });
      return false;
    }
    updateBookmark(
      tweetId,
      { syncedToXFolder: folderName, syncedToXAt: Date.now() },
      true,
    )
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
