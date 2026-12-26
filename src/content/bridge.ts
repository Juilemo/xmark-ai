import type { Bookmark, PushToXPlan } from '../lib/types.ts';
import { computeContentHash } from '../lib/x-parser.ts';

const CHANNEL = '__XMARK_AI_CAPTURE__';
const WIDGET_ID = 'xmark-ai-floating-host';
const SYNC_STATUS_KEY = 'xmark_ai_live_sync';
const PUSH_PLAN_KEY = 'xmark_ai_push_to_x_plan';

let pendingQueue: Bookmark[] = [];
let flushTimer: number | null = null;
let capturedIds = new Set<string>();
let sessionAdded = 0;
let totalInDb = 0;
let graphqlPagesSeen = 0;
let lastBottomCursor: string | null = null;
let lastHasBottomCursor: boolean | null = null;
let consecutiveEmptyPages = 0;
let rateLimitUntilTs = 0;
let pageEventWaiters: Array<
  (info: { addedInPage: number; hasBottomCursor: boolean; bottomCursor: string | null }) => void
> = [];

let isScrolling = false;
let stopScrollRequested = false;
let isPushing = false;
let stopPushRequested = false;
let knownXFolderNames = new Set<string>();
let pendingPushCount = 0;
let collapsed = false;
let lastStatusText = '';
let nonBookmarkStreak = 0;

let widgetHost: HTMLDivElement | null = null;
let widgetRoot: ShadowRoot | null = null;
let uiEls: {
  card?: HTMLDivElement;
  badge?: HTMLSpanElement;
  sub?: HTMLDivElement;
  body?: HTMLDivElement;
  minBtn?: HTMLButtonElement;
  syncBtn?: HTMLButtonElement;
  pushBtn?: HTMLButtonElement;
  openBtn?: HTMLButtonElement;
  classifyBtn?: HTMLButtonElement;
} = {};

function isBookmarksPage(): boolean {
  const path = location.pathname || '';
  return /^\/i\/bookmarks(\/|$)/i.test(path) || /^\/[^/]+\/bookmarks(\/|$)/i.test(path);
}

function isRuntimeAlive(): boolean {
  try {
    return Boolean(typeof chrome !== 'undefined' && chrome.runtime?.id);
  } catch {
    return false;
  }
}

function persistSyncStatus(status: {
  state: 'idle' | 'running' | 'rate_limit' | 'done' | 'stopped';
  text: string;
}) {
  if (!isRuntimeAlive()) return;
  try {
    chrome.storage?.local?.set({
      [SYNC_STATUS_KEY]: {
        ...status,
        pages: graphqlPagesSeen,
        captured: capturedIds.size,
        added: sessionAdded,
        total: totalInDb,
        updatedAt: Date.now(),
      },
    });
  } catch {
    // ignore
  }
}

function notifyPageEvent(info: {
  addedInPage: number;
  hasBottomCursor: boolean;
  bottomCursor: string | null;
}) {
  const waiters = pageEventWaiters.splice(0, pageEventWaiters.length);
  for (const fn of waiters) fn(info);
}

function waitForNextPageOrTimeout(ms: number): Promise<'page' | 'timeout'> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      pageEventWaiters = pageEventWaiters.filter((fn) => fn !== onPage);
      resolve('timeout');
    }, ms);
    const onPage = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve('page');
    };
    pageEventWaiters.push(onPage);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function enqueueBookmarks(items: Bookmark[]): number {
  if (!items.length) return 0;
  let newUnique = 0;
  for (const item of items) {
    if (!item?.id) continue;
    if (!capturedIds.has(item.id)) {
      capturedIds.add(item.id);
      newUnique++;
    }
    pendingQueue.push(item);
  }
  if (flushTimer == null) {
    flushTimer = window.setTimeout(() => flushQueue(), 300);
  }
  renderWidgetState();
  return newUnique;
}

function flushQueue(): Promise<void> {
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!pendingQueue.length || !isRuntimeAlive()) return Promise.resolve();

  const batch = pendingQueue.splice(0, 120);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: 'INGEST_BOOKMARKS', bookmarks: batch }, (res) => {
        if (!chrome.runtime.lastError && res?.ok) {
          sessionAdded += Number(res.added || 0);
          totalInDb = Number(res.total || totalInDb);
          renderWidgetState();
        }
        if (pendingQueue.length > 0) {
          flushQueue().then(resolve);
        } else {
          resolve();
        }
      });
    } catch {
      resolve();
    }
  });
}

function extractVisibleDOMBookmarks(): Bookmark[] {
  const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
  const out: Bookmark[] = [];
  let idx = 0;

  for (const art of articles) {
    try {
      const timeLink = art.querySelector('time')?.closest('a') as HTMLAnchorElement | null;
      const href = timeLink?.getAttribute('href') || '';
      const statusMatch = href.match(/^\/([^/]+)\/status\/(\d+)/);
      if (!statusMatch) continue;

      const handle = statusMatch[1];
      const id = statusMatch[2];
      if (capturedIds.has(id)) continue;

      const textEl = art.querySelector('[data-testid="tweetText"]');
      const text = (textEl?.textContent || '').trim();
      const userNameBlock = art.querySelector('[data-testid="User-Name"]');
      const rawName = userNameBlock?.querySelector('span')?.textContent?.trim() || handle;
      const avatarImg = art.querySelector('img[src*="profile_images"]') as HTMLImageElement | null;
      const timeStr = art.querySelector('time')?.getAttribute('datetime') || '';
      const createdAt = timeStr ? Date.parse(timeStr) || Date.now() : Date.now();

      const photos = Array.from(art.querySelectorAll('[data-testid="tweetPhoto"] img'))
        .map((img) => (img as HTMLImageElement).src)
        .filter((src) => src && !src.includes('profile_images'));

      const externalLinks = Array.from(art.querySelectorAll('a[href^="https://t.co/"]'))
        .map((a) => ({
          url: (a as HTMLAnchorElement).href,
          displayUrl: (a.textContent || '').trim() || 'link',
          domain: 'link',
        }))
        .slice(0, 3);

      const parseAriaCount = (testId: string) => {
        const el = art.querySelector(`[data-testid="${testId}"]`);
        const label = el?.getAttribute('aria-label') || el?.textContent || '';
        const m = label.match(/([\d.,]+)\s*([KMB]?)/i);
        if (!m) return 0;
        const base = parseFloat(m[1].replace(/,/g, ''));
        const unit = m[2].toUpperCase();
        if (unit === 'K') return Math.round(base * 1000);
        if (unit === 'M') return Math.round(base * 1_000_000);
        return Math.round(base || 0);
      };

      const bm: Bookmark = {
        id,
        url: `https://x.com/${handle}/status/${id}`,
        authorName: rawName,
        authorHandle: handle,
        authorAvatar: avatarImg?.src,
        text: text || (photos.length ? '[媒体内容]' : '[书签内容]'),
        media: photos.map((p) => ({ type: 'photo', url: p, previewUrl: p })),
        links: externalLinks,
        hashtags: Array.from(text.matchAll(/#([^\s#]+)/g)).map((m) => m[1]),
        metrics: {
          likes: parseAriaCount('like'),
          retweets: parseAriaCount('retweet'),
          replies: parseAriaCount('reply'),
          bookmarks: parseAriaCount('bookmark'),
        },
        createdAt,
        bookmarkedAt: Date.now() - idx++ * 1000,
        syncedAt: Date.now(),
        folderId: null,
        tags: [],
        aiStatus: 'none',
        proposal: null,
        contentHash: computeContentHash(text, handle),
        source: 'x-dom',
      };
      out.push(bm);
    } catch {
      // skip malformed tweet
    }
  }
  return out;
}

function getScrollMetrics() {
  const el = (document.scrollingElement || document.documentElement) as HTMLElement;
  return {
    el,
    scrollTop: el.scrollTop || window.scrollY || 0,
    scrollHeight: el.scrollHeight || document.documentElement.scrollHeight || 0,
    clientHeight: el.clientHeight || window.innerHeight || 0,
  };
}

function jumpToBottom() {
  const m = getScrollMetrics();
  m.el.scrollTop = m.scrollHeight;
  window.scrollTo({ top: m.scrollHeight, behavior: 'instant' as ScrollBehavior });

  const articles = document.querySelectorAll('article[data-testid="tweet"]');
  const last = articles[articles.length - 1];
  if (last) {
    try {
      last.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'end' });
    } catch {
      // ignore
    }
  }
  window.dispatchEvent(new Event('scroll'));
}

async function nudgeToRetriggerObserver() {
  const m = getScrollMetrics();
  const upPos = Math.max(0, m.scrollHeight - m.clientHeight - 480);
  m.el.scrollTop = upPos;
  window.scrollTo({ top: upPos, behavior: 'instant' as ScrollBehavior });
  window.dispatchEvent(new Event('scroll'));
  await sleep(260);
  jumpToBottom();
}

function isLoadingSpinnerVisible(): boolean {
  return document.querySelectorAll('[data-testid="primaryColumn"] [role="progressbar"]').length > 0;
}

async function runAutoScrollSync(maxItems = 0) {
  if (isScrolling) {
    stopScrollRequested = true;
    return;
  }
  if (!isRuntimeAlive()) {
    renderWidgetState('扩展已更新，请刷新当前 X 页面后再同步');
    return;
  }

  isScrolling = true;
  stopScrollRequested = false;
  consecutiveEmptyPages = 0;
  const limit = Number.isFinite(maxItems) && maxItems > 0 ? maxItems : Infinity;

  const startMsg = '正在抓取当前页书签…';
  renderWidgetState(startMsg);
  persistSyncStatus({ state: 'running', text: startMsg });

  enqueueBookmarks(extractVisibleDOMBookmarks());

  let stallRounds = 0;
  const maxStallRounds = 10;
  let lastCount = capturedIds.size;
  let lastHeight = getScrollMetrics().scrollHeight;
  let lastSeenCursor = lastBottomCursor;
  let repeatedCursorCount = 0;
  let endReason: 'end' | 'limit' | 'stopped' | 'stall' = 'end';

  while (!stopScrollRequested) {
    if (capturedIds.size >= limit) {
      endReason = 'limit';
      break;
    }

    while (rateLimitUntilTs > Date.now() && !stopScrollRequested) {
      const waitSec = Math.ceil((rateLimitUntilTs - Date.now()) / 1000);
      const msg = `X 接口限流，${waitSec} 秒后自动继续…`;
      renderWidgetState(msg);
      persistSyncStatus({ state: 'rate_limit', text: msg });
      await sleep(1000);
    }
    if (stopScrollRequested) {
      endReason = 'stopped';
      break;
    }

    if (lastHasBottomCursor === false && graphqlPagesSeen > 0 && stallRounds >= 1) {
      endReason = 'end';
      break;
    }
    if (consecutiveEmptyPages >= 3) {
      endReason = 'end';
      break;
    }

    const pagesBefore = graphqlPagesSeen;
    jumpToBottom();
    const waitResult = await waitForNextPageOrTimeout(2200);

    const domItems = extractVisibleDOMBookmarks();
    if (domItems.length) enqueueBookmarks(domItems);

    const curCount = capturedIds.size;
    const curHeight = getScrollMetrics().scrollHeight;
    const gotGraphQLPage = waitResult === 'page' || graphqlPagesSeen > pagesBefore;

    if (gotGraphQLPage) {
      stallRounds = 0;
      if (lastBottomCursor && lastBottomCursor === lastSeenCursor) {
        repeatedCursorCount++;
        if (repeatedCursorCount >= 3) {
          endReason = 'end';
          break;
        }
      } else {
        repeatedCursorCount = 0;
        lastSeenCursor = lastBottomCursor;
      }
      lastCount = curCount;
      lastHeight = curHeight;

      const pageHint = graphqlPagesSeen > 0 ? `第 ${graphqlPagesSeen} 页 · ` : '';
      const msg = `正在翻页抓取… ${pageHint}已捕获 ${curCount} 条`;
      renderWidgetState(msg);
      persistSyncStatus({ state: 'running', text: msg });

      await sleep(420 + Math.floor(Math.random() * 260));
      continue;
    }

    if (curCount > lastCount || curHeight > lastHeight + 120) {
      stallRounds = 0;
      lastCount = curCount;
      lastHeight = curHeight;
      const msg = `正在翻页抓取… 已捕获 ${curCount} 条`;
      renderWidgetState(msg);
      persistSyncStatus({ state: 'running', text: msg });
      await sleep(300);
      continue;
    }

    if (isLoadingSpinnerVisible() && stallRounds < maxStallRounds) {
      const msg = `X 正在加载下一页… 已捕获 ${curCount} 条`;
      renderWidgetState(msg);
      persistSyncStatus({ state: 'running', text: msg });
      await sleep(1400);
      stallRounds += 0.5;
      continue;
    }

    stallRounds++;
    if (stallRounds >= maxStallRounds) {
      endReason = 'stall';
      break;
    }

    const msg = `正在触发下一页 (${Math.ceil(stallRounds)}/${maxStallRounds})… 已捕获 ${curCount} 条`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'running', text: msg });
    await nudgeToRetriggerObserver();
    await sleep(600);
  }

  if (stopScrollRequested && endReason !== 'limit') {
    endReason = 'stopped';
  }

  await flushQueue();
  isScrolling = false;
  stopScrollRequested = false;

  const finalCount = capturedIds.size;
  const dbText = totalInDb > 0 ? `（库内共 ${totalInDb} 条）` : '';
  const doneMsg =
    endReason === 'stopped'
      ? `已停止 · 本次已保存 ${finalCount} 条${dbText}`
      : endReason === 'limit'
        ? `已达上限 · 本次捕获 ${finalCount} 条${dbText}`
        : endReason === 'end'
          ? `✓ 已抓完全部书签 · 本次 ${finalCount} 条${dbText}`
          : `同步完成 · 本次 ${finalCount} 条${dbText}`;
  renderWidgetState(doneMsg);
  persistSyncStatus({ state: endReason === 'stopped' ? 'stopped' : 'done', text: doneMsg });
}

function applyHostStyles(host: HTMLDivElement, visible: boolean) {
  // Position above X's bottom-right Grok / Messages buttons & avoid backdrop-filter compositor flicker
  host.style.setProperty('all', 'initial', 'important');
  host.style.setProperty('position', 'fixed', 'important');
  host.style.setProperty('right', '24px', 'important');
  host.style.setProperty('bottom', '84px', 'important');
  host.style.setProperty('z-index', '2147483647', 'important');
  host.style.setProperty('display', visible ? 'block' : 'none', 'important');
  host.style.setProperty('visibility', 'visible', 'important');
  host.style.setProperty('opacity', '1', 'important');
  host.style.setProperty('pointer-events', 'auto', 'important');
  host.style.setProperty('transform', 'none', 'important');
  host.style.setProperty(
    'font-family',
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    'important',
  );
}

function normXName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function scanVisibleXFolderNames() {
  const els = Array.from(
    document.querySelectorAll('a[href^="/i/bookmarks/"], [role="dialog"] a[href*="/bookmarks/"]'),
  );
  for (const el of els) {
    const href = el.getAttribute('href') || '';
    if (/\/bookmarks\/all/i.test(href)) continue;
    const text = (el.textContent || '').trim();
    if (text && text.length <= 40) knownXFolderNames.add(normXName(text));
  }
}

async function waitFor<T>(fn: () => T | null | undefined, timeoutMs = 2500, stepMs = 100): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val) return val;
    await sleep(stepMs);
  }
  return null;
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function pressEscape() {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }),
  );
}

function findCreateFolderButton(): HTMLElement | null {
  const direct = document.querySelector<HTMLElement>(
    '[data-testid="createBookmarkFolder"], button[aria-label*="Create folder" i], button[aria-label*="New folder" i], button[aria-label*="Create bookmark folder" i], button[aria-label*="新建文件夹"], button[aria-label*="创建文件夹"], button[aria-label*="Add folder" i]',
  );
  if (direct) return direct;

  // Fallback: look for the '+' button next to "Bookmarks" heading (as seen on X's Bookmarks popover/header)
  const candidates = Array.from(document.querySelectorAll<HTMLElement>('button, a[role="button"]'));
  for (const btn of candidates) {
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    if (label && (/create|add|new|新建|创建|添加/.test(label)) && btn.querySelector('svg')) {
      const container = btn.closest('header, [role="dialog"], [data-testid="primaryColumn"], nav, div');
      const ctxText = (container?.parentElement?.textContent || '').toLowerCase();
      if (/bookmark|书签/.test(ctxText)) return btn;
    }
  }
  // Heuristic: button inside a row containing "Bookmarks" title with a plus SVG (2nd icon button, excluding "...")
  const headers = Array.from(document.querySelectorAll('h2, h1, span, div')).filter((el) => {
    const t = (el.textContent || '').trim();
    return el.children.length === 0 && /^(Bookmarks|书签)$/i.test(t);
  });
  for (const h of headers) {
    const row = h.parentElement?.parentElement || h.parentElement;
    if (!row) continue;
    const btns = Array.from(row.querySelectorAll<HTMLElement>('button')).filter((b) => {
      const l = (b.getAttribute('aria-label') || '').toLowerCase();
      if (/more|更多|back|返回|close|关闭/.test(l)) return false;
      return Boolean(b.querySelector('svg'));
    });
    if (btns.length > 0) return btns[btns.length - 1];
  }
  return null;
}

async function createXFolderViaUI(folderName: string): Promise<boolean> {
  scanVisibleXFolderNames();
  if (knownXFolderNames.has(normXName(folderName))) return true;

  // If currently inside /i/bookmarks/all, click back link to /i/bookmarks where '+' lives
  if (!findCreateFolderButton() && /^\/i\/bookmarks\/.+/i.test(location.pathname)) {
    const back = document.querySelector<HTMLElement>('a[href="/i/bookmarks"], button[aria-label*="Back" i], button[aria-label*="返回"]');
    if (back) {
      back.click();
      await sleep(700);
    }
  }

  const plusBtn = await waitFor(() => findCreateFolderButton(), 2500);
  if (!plusBtn) return false;
  plusBtn.click();

  const input = await waitFor<HTMLInputElement>(
    () =>
      document.querySelector<HTMLInputElement>(
        '[role="dialog"] input[type="text"], [data-testid="SheetDialog"] input, input[name*="folder" i], input[name="name"], input[placeholder*="folder" i], input[placeholder*="Name" i], input[placeholder*="名称"]',
      ),
    2500,
  );
  if (!input) {
    pressEscape();
    return false;
  }

  const safeName = Array.from(folderName.trim()).slice(0, 25).join('').trim();
  setReactInputValue(input, safeName);
  await sleep(220);

  const scope = input.closest('[role="dialog"], [data-testid="SheetDialog"]') || document;
  const saveBtn = await waitFor<HTMLButtonElement>(() => {
    const btns = Array.from(scope.querySelectorAll<HTMLButtonElement>('button'));
    return (
      btns.find((b) => {
        const t = (b.textContent || '').trim().toLowerCase();
        const dis = b.disabled || b.getAttribute('aria-disabled') === 'true';
        return !dis && /^(create|save|done|创建|保存|完成)$/.test(t);
      }) || null
    );
  }, 1500);

  if (!saveBtn) {
    pressEscape();
    return false;
  }

  saveBtn.click();
  await sleep(750);
  knownXFolderNames.add(normXName(safeName));
  return true;
}

async function openAllBookmarksTimeline(): Promise<boolean> {
  if (/^\/i\/bookmarks\/all/i.test(location.pathname)) return true;
  if (document.querySelectorAll('article[data-testid="tweet"]').length > 0 && /^\/i\/bookmarks$/i.test(location.pathname)) {
    return true;
  }
  const allLink = document.querySelector<HTMLElement>('a[href="/i/bookmarks/all"]');
  if (allLink) {
    allLink.click();
    await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 4000);
    return true;
  }
  // Fallback: match text "All Bookmarks" / "所有书签"
  const els = Array.from(document.querySelectorAll<HTMLElement>('a, button, div[role="button"]'));
  const hit = els.find((el) => /^(All Bookmarks|所有书签|全部书签)$/i.test((el.textContent || '').trim()));
  if (hit) {
    hit.click();
    await waitFor(() => document.querySelector('article[data-testid="tweet"]'), 4000);
    return true;
  }
  return document.querySelectorAll('article[data-testid="tweet"]').length > 0;
}

function getTweetIdFromArticle(art: Element): string | null {
  const timeLink = art.querySelector('time')?.closest('a') as HTMLAnchorElement | null;
  const href = timeLink?.getAttribute('href') || '';
  return href.match(/\/status\/(\d+)/)?.[1] || null;
}

function findAddToFolderMenuItem(): { item: HTMLElement | null; availableLabels: string[] } {
  const menus = Array.from(document.querySelectorAll('[role="menu"], [data-testid="Dropdown"], [role="dialog"]'));
  const items: HTMLElement[] = [];
  for (const m of menus) {
    items.push(...Array.from(m.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"], button')));
  }
  const labels = items
    .map((el) => (el.textContent || '').trim().replace(/\s+/g, ' '))
    .filter((t) => t.length > 0 && t.length <= 48);
  const hit =
    items.find((el) =>
      /(add to folder|bookmark to folder|add\/remove from folders|manage folders|添加到文件夹|加入文件夹|管理文件夹|收藏到文件夹|书签文件夹)/i.test(
        (el.textContent || '').trim(),
      ),
    ) || null;
  return { item: hit, availableLabels: Array.from(new Set(labels)).slice(0, 6) };
}

function findFolderRowInPicker(targetName: string): HTMLElement | null {
  const normTarget = normXName(targetName);
  const bareTarget = normTarget.replace(/^[\p{Extended_Pictographic}\s]+/u, '').trim();
  const containers = Array.from(document.querySelectorAll('[role="dialog"], [role="menu"], [data-testid="SheetDialog"]'));
  for (const c of containers) {
    const candidates = Array.from(
      c.querySelectorAll<HTMLElement>('[role="checkbox"], [role="menuitemcheckbox"], [role="menuitem"], [role="option"], label, button, div[role="button"]'),
    );
    for (const el of candidates) {
      const txt = normXName(el.textContent || '');
      if (!txt) continue;
      const bareTxt = txt.replace(/^[\p{Extended_Pictographic}\s]+/u, '').trim();
      if (txt === normTarget || (bareTarget && bareTxt === bareTarget)) {
        return el;
      }
    }
  }
  return null;
}

function isRowAlreadyChecked(el: HTMLElement): boolean {
  if (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true') return true;
  const cb = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (cb?.checked) return true;
  return false;
}

async function assignTweetArticleToFolder(
  art: Element,
  folderName: string,
): Promise<{ status: 'ok' | 'menu_missing' | 'folder_missing' | 'no_share'; hint?: string }> {
  art.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'center' });
  await sleep(220);

  // Use Share menu ONLY — never click removeBookmark so user's bookmark is never deleted!
  const shareBtn = art.querySelector<HTMLElement>(
    'button[aria-label*="Share" i], button[aria-label*="分享"], [data-testid="share"]',
  );
  if (!shareBtn) return { status: 'no_share' };
  shareBtn.click();

  let lastLabels: string[] = [];
  const menuItem = await waitFor(() => {
    const res = findAddToFolderMenuItem();
    lastLabels = res.availableLabels;
    return res.item;
  }, 1500);

  if (!menuItem) {
    pressEscape();
    await sleep(200);
    return { status: 'menu_missing', hint: lastLabels.join(' / ') };
  }

  menuItem.click();
  const row = await waitFor(() => findFolderRowInPicker(folderName), 2200);
  if (!row) {
    pressEscape();
    await sleep(200);
    return { status: 'folder_missing' };
  }

  if (!isRowAlreadyChecked(row)) {
    row.click();
    await sleep(320);
  }

  // Click Done/Save if picker requires confirmation; otherwise close with Escape
  const dialog = row.closest('[role="dialog"], [data-testid="SheetDialog"]');
  const doneBtn = dialog
    ? Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        /^(done|save|完成|保存)$/i.test((b.textContent || '').trim()),
      )
    : null;
  if (doneBtn) doneBtn.click();
  else pressEscape();

  await sleep(420 + Math.floor(Math.random() * 240));
  return { status: 'ok' };
}

function markTweetSyncedToX(tweetId: string, folderName: string): Promise<void> {
  if (!isRuntimeAlive()) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: 'MARK_SYNCED_TO_X', tweetId, folderName }, () => resolve());
    } catch {
      resolve();
    }
  });
}

async function runPushToXFolders(planOverride?: PushToXPlan) {
  if (isPushing) {
    stopPushRequested = true;
    return;
  }
  if (isScrolling) {
    renderWidgetState('请先停止抓取同步，再写入 X 分类');
    return;
  }
  if (!isRuntimeAlive()) {
    renderWidgetState('扩展已更新，请刷新当前 X 页面');
    return;
  }

  let plan = planOverride || null;
  if (!plan) {
    try {
      const stored = await chrome.storage.local.get(PUSH_PLAN_KEY);
      plan = (stored[PUSH_PLAN_KEY] as PushToXPlan) || null;
    } catch {
      plan = null;
    }
  }
  if (!plan || (!plan.folders.length && !plan.items.length)) {
    renderWidgetState('请先在工作台点击「同步分类到 X」生成计划');
    return;
  }

  isPushing = true;
  stopPushRequested = false;

  // Step 1: Create any missing folders on X
  let createdCount = 0;
  let folderFailed: string[] = [];
  for (let i = 0; i < plan.folders.length && !stopPushRequested; i++) {
    const fName = plan.folders[i];
    const msg = `Step 1/2 · 准备文件夹 (${i + 1}/${plan.folders.length})：${fName}`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'running', text: msg });
    const ok = await createXFolderViaUI(fName);
    if (ok) createdCount++;
    else folderFailed.push(fName);
    await sleep(350);
  }

  if (stopPushRequested) {
    isPushing = false;
    stopPushRequested = false;
    const msg = `已停止 · 已处理文件夹 ${createdCount}/${plan.folders.length}`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'stopped', text: msg });
    return;
  }

  if (plan.items.length === 0) {
    isPushing = false;
    const msg = `✓ 文件夹准备完成 (${createdCount}/${plan.folders.length})，无待写入书签`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'done', text: msg });
    return;
  }

  if (folderFailed.length === plan.folders.length && plan.folders.length > 0) {
    isPushing = false;
    const msg = `未找到 X「+ 新建文件夹」按钮，请先回到 x.com/i/bookmarks（确认有 X Premium）`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'stopped', text: msg });
    return;
  }

  // Step 2: Open All Bookmarks and assign each categorized tweet via Share -> Add to Folder
  const pendingMap = new Map<string, string>();
  for (const it of plan.items) pendingMap.set(it.tweetId, it.folderName);
  pendingPushCount = pendingMap.size;

  renderWidgetState(`Step 2/2 · 正在进入 All Bookmarks…`);
  const onTimeline = await openAllBookmarksTimeline();
  if (!onTimeline) {
    isPushing = false;
    const msg = `请先点击「All Bookmarks」进入全部书签列表，再点「写入 X 分类」`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'stopped', text: msg });
    return;
  }

  let assignedCount = 0;
  let menuMissStreak = 0;
  let stallScrolls = 0;
  let lastHeight = getScrollMetrics().scrollHeight;
  let pausedReason = '';
  const totalTarget = pendingMap.size;

  // Scroll from top so newest bookmarks aren't missed
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  await sleep(400);

  while (!stopPushRequested && pendingMap.size > 0 && stallScrolls < 14) {
    const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    for (const art of articles) {
      if (stopPushRequested) break;
      const tid = getTweetIdFromArticle(art);
      if (!tid) continue;
      const targetFolder = pendingMap.get(tid);
      if (!targetFolder) continue;

      const msg = `Step 2/2 · 写入 (${assignedCount}/${totalTarget}) → ${targetFolder}`;
      renderWidgetState(msg);
      persistSyncStatus({ state: 'running', text: msg });

      const res = await assignTweetArticleToFolder(art, targetFolder);
      if (res.status === 'ok') {
        assignedCount++;
        menuMissStreak = 0;
        pendingMap.delete(tid);
        pendingPushCount = pendingMap.size;
        await markTweetSyncedToX(tid, targetFolder);
      } else if (res.status === 'menu_missing') {
        menuMissStreak++;
        if (menuMissStreak >= 2) {
          pausedReason = `X 分享菜单未检测到「Add to folder」选项（当前菜单：${res.hint || '未知'}），请反馈给我适配`;
          stopPushRequested = true;
          break;
        }
      } else if (res.status === 'folder_missing') {
        // Folder wasn't found in picker (maybe truncated differently); skip just this item so batch continues
        pendingMap.delete(tid);
        pendingPushCount = pendingMap.size;
      }
    }

    if (stopPushRequested || pendingMap.size === 0) break;

    const m = getScrollMetrics();
    const step = Math.max(500, Math.round(m.clientHeight * 0.72));
    window.scrollBy({ top: step, behavior: 'instant' as ScrollBehavior });
    await sleep(650);

    const newMetrics = getScrollMetrics();
    const atBottom = newMetrics.scrollTop + newMetrics.clientHeight >= newMetrics.scrollHeight - 80;
    if (atBottom && newMetrics.scrollHeight === lastHeight) {
      stallScrolls++;
      await nudgeToRetriggerObserver();
      await sleep(900);
    } else {
      stallScrolls = 0;
      lastHeight = newMetrics.scrollHeight;
    }
  }

  isPushing = false;
  stopPushRequested = false;

  // Persist remaining items back into the plan so user can resume seamlessly
  if (isRuntimeAlive()) {
    const remainingItems = plan.items.filter((it) => pendingMap.has(it.tweetId));
    pendingPushCount = remainingItems.length;
    await chrome.storage.local.set({
      [PUSH_PLAN_KEY]: { ...plan, items: remainingItems },
    });
  }

  const finalMsg = pausedReason
    ? `已暂停 (${assignedCount}/${totalTarget})：${pausedReason}`
    : pendingMap.size === 0
      ? `✓ 已全部写入 X 分类！共完成 ${assignedCount} 条`
      : `已保存进度：写入 ${assignedCount}/${totalTarget} 条（剩余 ${pendingMap.size} 条）`;
  renderWidgetState(finalMsg);
  persistSyncStatus({ state: pausedReason ? 'stopped' : 'done', text: finalMsg });
}

function renderWidgetState(statusText?: string) {
  if (typeof statusText === 'string') {
    lastStatusText = statusText;
  }
  const { badge, sub, syncBtn, pushBtn, body, minBtn, card } = uiEls;
  if (!badge || !sub || !syncBtn || !body || !minBtn || !card) return;

  badge.textContent = String(Math.max(totalInDb, capturedIds.size));
  if (lastStatusText) {
    sub.textContent = lastStatusText;
  } else if (sessionAdded > 0) {
    sub.textContent = `本次新增 ${sessionAdded} 条 · 库内 ${totalInDb} 条`;
  } else {
    sub.textContent = totalInDb > 0 ? `已存档 ${totalInDb} 条书签` : '点击一键抓取全部书签';
  }

  syncBtn.textContent = isScrolling ? '停止同步' : '同步全部';
  syncBtn.style.background = isScrolling ? '#dc2626' : '#4f46e5';
  syncBtn.style.borderColor = isScrolling ? '#ef4444' : '#6366f1';

  if (pushBtn) {
    pushBtn.textContent = isPushing
      ? '停止写入 X 分类'
      : pendingPushCount > 0
        ? `↑ 写入 X 分类 (${pendingPushCount})`
        : '↑ 同步分类到 X';
    pushBtn.style.background = isPushing ? '#dc2626' : 'rgba(14,165,233,0.18)';
    pushBtn.style.borderColor = isPushing ? '#ef4444' : 'rgba(56,189,248,0.45)';
    pushBtn.style.color = isPushing ? '#fff' : '#7dd3fc';
  }

  body.style.display = collapsed ? 'none' : 'flex';
  card.style.width = collapsed ? 'auto' : '276px';
  minBtn.textContent = collapsed ? '+' : '−';
}

function buildWidgetDOM(shadow: ShadowRoot) {
  // Construct purely with DOM APIs (immune to CSP / Trusted Types innerHTML restrictions)
  const card = document.createElement('div');
  card.style.cssText =
    'width:268px;background:#11141d;color:#f8fafc;border:1px solid rgba(255,255,255,0.18);border-radius:16px;box-shadow:0 18px 44px rgba(0,0,0,0.52);overflow:hidden;font-size:13px;line-height:1.4;box-sizing:border-box;';

  const hdr = document.createElement('div');
  hdr.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 12px;border-bottom:1px solid rgba(255,255,255,0.1);';

  const brand = document.createElement('div');
  brand.style.cssText = 'display:flex;align-items:center;gap:7px;font-weight:700;white-space:nowrap;';

  const dot = document.createElement('span');
  dot.style.cssText =
    'width:9px;height:9px;border-radius:99px;display:inline-block;background:linear-gradient(135deg,#6366f1,#38bdf8);box-shadow:0 0 10px rgba(99,102,241,0.9);';

  const title = document.createElement('span');
  title.textContent = 'XMark AI';
  title.style.cssText = 'color:#f8fafc;font-size:13px;font-weight:700;';

  const badge = document.createElement('span');
  badge.textContent = '0';
  badge.style.cssText =
    'background:rgba(99,102,241,0.28);color:#c7d2fe;padding:1px 7px;border-radius:99px;font-size:11px;font-weight:600;';

  brand.append(dot, title, badge);

  const minBtn = document.createElement('button');
  minBtn.type = 'button';
  minBtn.textContent = '−';
  minBtn.title = '折叠/展开';
  minBtn.style.cssText =
    'background:transparent;border:none;color:#cbd5e1;cursor:pointer;font-size:16px;line-height:1;padding:2px 6px;border-radius:6px;';

  hdr.append(brand, minBtn);

  const body = document.createElement('div');
  body.style.cssText = 'display:flex;flex-direction:column;gap:9px;padding:11px 12px 12px;';

  const sub = document.createElement('div');
  sub.textContent = '点击一键抓取全部书签';
  sub.style.cssText = 'color:#cbd5e1;font-size:12px;line-height:1.45;min-height:18px;word-break:break-word;';

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:7px;';

  const syncBtn = document.createElement('button');
  syncBtn.type = 'button';
  syncBtn.textContent = '同步全部';
  syncBtn.style.cssText =
    'flex:1;height:33px;border-radius:10px;border:1px solid #6366f1;background:#4f46e5;color:#fff;font-size:12px;font-weight:600;cursor:pointer;';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = '打开库';
  openBtn.style.cssText =
    'flex:1;height:33px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.08);color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer;';

  row.append(syncBtn, openBtn);

  const pushBtn = document.createElement('button');
  pushBtn.type = 'button';
  pushBtn.textContent = '↑ 同步分类到 X';
  pushBtn.style.cssText =
    'width:100%;height:32px;border-radius:10px;border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.18);color:#7dd3fc;font-size:12px;font-weight:600;cursor:pointer;';

  const classifyBtn = document.createElement('button');
  classifyBtn.type = 'button';
  classifyBtn.textContent = '✨ 打开并 AI 自动分类';
  classifyBtn.style.cssText =
    'width:100%;height:33px;border-radius:10px;border:none;background:linear-gradient(135deg,#4f46e5,#0ea5e9);color:#fff;font-size:12px;font-weight:600;cursor:pointer;';

  body.append(sub, row, pushBtn, classifyBtn);
  card.append(hdr, body);
  shadow.appendChild(card);

  minBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    renderWidgetState();
  });
  syncBtn.addEventListener('click', () => {
    runAutoScrollSync(0);
  });
  pushBtn.addEventListener('click', () => {
    runPushToXFolders();
  });
  openBtn.addEventListener('click', () => {
    if (isRuntimeAlive()) chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD' });
    else renderWidgetState('扩展已更新，请刷新当前 X 页面');
  });
  classifyBtn.addEventListener('click', () => {
    if (isRuntimeAlive()) chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD', hash: 'classify' });
    else renderWidgetState('扩展已更新，请刷新当前 X 页面');
  });

  uiEls = { card, badge, sub, body, minBtn, syncBtn, pushBtn, openBtn, classifyBtn };
}

function ensureWidget() {
  const onBookmarks = isBookmarksPage();
  if (!onBookmarks) {
    nonBookmarkStreak++;
    // Debounce hiding so transient SPA route transitions never flash/remove the widget
    if (nonBookmarkStreak >= 2 && widgetHost) {
      applyHostStyles(widgetHost, false);
    }
    return;
  }
  nonBookmarkStreak = 0;

  const existing = document.getElementById(WIDGET_ID) as HTMLDivElement | null;
  if (existing && existing.isConnected && widgetRoot) {
    applyHostStyles(existing, true);
    renderWidgetState();
    return;
  }
  if (existing) existing.remove();

  // Mount onto document.documentElement (<html>) so X's React root / body churn never removes it
  const mountParent = document.documentElement || document.body;
  if (!mountParent) return;

  const host = document.createElement('div');
  host.id = WIDGET_ID;
  host.setAttribute('data-xmark-ai', '1');
  applyHostStyles(host, true);

  const shadow = host.attachShadow({ mode: 'open' });
  widgetHost = host;
  widgetRoot = shadow;
  buildWidgetDOM(shadow);
  mountParent.appendChild(host);
  renderWidgetState();

  if (isRuntimeAlive()) {
    chrome.runtime.sendMessage({ type: 'GET_COUNTS' }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) return;
      totalInDb = Number(res.total || 0);
      renderWidgetState();
    });
    chrome.storage?.local?.get(PUSH_PLAN_KEY, (stored) => {
      const p = stored?.[PUSH_PLAN_KEY] as PushToXPlan | undefined;
      if (p?.items?.length) {
        pendingPushCount = p.items.length;
        renderWidgetState();
      }
    });
  }

  // Passively grab any tweets already rendered on initial bookmarks view
  window.setTimeout(() => {
    const initial = extractVisibleDOMBookmarks();
    if (initial.length) enqueueBookmarks(initial);
  }, 1000);
}

let lastPageAddedUnique = 0;

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.channel !== CHANNEL) return;

  if (data.kind === 'folders' && Array.isArray(data.folders)) {
    for (const f of data.folders) {
      if (f?.name) knownXFolderNames.add(normXName(String(f.name)));
    }
    return;
  }

  if (data.kind === 'bookmarks' && Array.isArray(data.bookmarks)) {
    lastPageAddedUnique = enqueueBookmarks(data.bookmarks as Bookmark[]);
    return;
  }

  if (data.kind === 'page_meta') {
    graphqlPagesSeen++;
    lastBottomCursor = typeof data.bottomCursor === 'string' ? data.bottomCursor : null;
    lastHasBottomCursor = Boolean(data.hasBottomCursor);

    const addedInPage = lastPageAddedUnique;
    lastPageAddedUnique = 0;

    if (isScrolling && Number(data.entryCount || 0) === 0) {
      consecutiveEmptyPages++;
    } else if (Number(data.entryCount || 0) > 0) {
      consecutiveEmptyPages = 0;
    }

    notifyPageEvent({
      addedInPage,
      hasBottomCursor: lastHasBottomCursor,
      bottomCursor: lastBottomCursor,
    });
    return;
  }

  if (data.kind === 'rate_limit') {
    const sec = Math.max(15, Math.min(240, Number(data.retryAfterSec || 60)));
    rateLimitUntilTs = Date.now() + sec * 1000;
    const msg = `X 接口限流，${sec} 秒后自动继续…`;
    renderWidgetState(msg);
    persistSyncStatus({ state: 'rate_limit', text: msg });
    notifyPageEvent({ addedInPage: 0, hasBottomCursor: true, bottomCursor: lastBottomCursor });
  }
});

if (isRuntimeAlive()) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'START_PAGE_SYNC') {
      ensureWidget();
      const maxItems = Number(msg.maxItems ?? 0);
      runAutoScrollSync(Number.isFinite(maxItems) && maxItems > 0 ? maxItems : 0);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === 'STOP_PAGE_SYNC') {
      stopScrollRequested = true;
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === 'CAPTURE_VISIBLE') {
      const found = extractVisibleDOMBookmarks();
      if (found.length) enqueueBookmarks(found);
      sendResponse({ ok: true, count: found.length });
      return false;
    }
    if (msg?.type === 'START_PUSH_TO_X') {
      ensureWidget();
      runPushToXFolders(msg.plan as PushToXPlan | undefined);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === 'STOP_PUSH_TO_X') {
      stopPushRequested = true;
      sendResponse({ ok: true });
      return false;
    }
  });
  chrome.storage?.onChanged?.addListener((changes) => {
    if (changes[PUSH_PLAN_KEY]?.newValue) {
      const p = changes[PUSH_PLAN_KEY].newValue as PushToXPlan;
      pendingPushCount = p?.items?.length || 0;
      renderWidgetState();
    }
  });
}

// Self-healing watchdog: re-assert widget presence & visibility even if X mutates the DOM or navigates via SPA
const watchdogTimer = window.setInterval(() => {
  ensureWidget();
}, 600);
window.addEventListener('beforeunload', () => clearInterval(watchdogTimer));

// Re-check immediately on SPA history changes
window.addEventListener('popstate', () => ensureWidget());

ensureWidget();
