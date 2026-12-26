import type { Bookmark, BookmarkLink, BookmarkMedia, QuotedTweet } from './types.ts';

function safeDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function cleanText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function computeContentHash(text: string, authorHandle: string): string {
  const s = `${authorHandle.toLowerCase()}|${text.slice(0, 280)}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function unwrapTweetNode(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  let node = raw;
  // Unwrap TweetWithVisibilityResults / wrapper objects
  if (node.__typename === 'TweetWithVisibilityResults' && node.tweet) {
    node = node.tweet;
  } else if (node.tweet && node.tweet.rest_id) {
    node = node.tweet;
  }
  if (!node.rest_id && !node.legacy?.id_str) return null;
  if (node.__typename === 'TweetTombstone' || node.__typename === 'TweetUnavailable') return null;
  return node;
}

function extractUser(node: any): {
  name: string;
  handle: string;
  avatar?: string;
  verified?: boolean;
} {
  const userResult = node.core?.user_results?.result || {};
  const uCore = userResult.core || {};
  const uLegacy = userResult.legacy || {};
  const avatar =
    userResult.avatar?.image_url ||
    uLegacy.profile_image_url_https ||
    undefined;
  const name = uCore.name || uLegacy.name || uLegacy.screen_name || 'Unknown';
  const handle = (uCore.screen_name || uLegacy.screen_name || 'unknown').replace(/^@/, '');
  const verified = Boolean(userResult.is_blue_verified || uLegacy.verified);
  return { name, handle, avatar, verified };
}

function extractLinks(legacy: any, noteEntities: any, articleNode: any): BookmarkLink[] {
  const seen = new Set<string>();
  const links: BookmarkLink[] = [];
  const rawUrls: any[] = [
    ...(noteEntities?.urls || []),
    ...(legacy?.entities?.urls || []),
  ];
  for (const u of rawUrls) {
    const expanded = u.expanded_url || u.url;
    if (!expanded || seen.has(expanded)) continue;
    // Skip internal tweet self-links to photo/video
    if (/^https?:\/\/(x|twitter)\.com\/[^/]+\/status\/\d+\/(photo|video)\//i.test(expanded)) {
      continue;
    }
    seen.add(expanded);
    links.push({
      url: expanded,
      displayUrl: u.display_url || expanded.replace(/^https?:\/\//, '').slice(0, 48),
      domain: safeDomain(expanded),
    });
  }
  if (articleNode?.id && articleNode?.title) {
    // Keep article metadata attached via title
  }
  return links;
}

function extractMedia(legacy: any): BookmarkMedia[] {
  const mediaList: any[] = legacy?.extended_entities?.media || legacy?.entities?.media || [];
  const out: BookmarkMedia[] = [];
  for (const m of mediaList) {
    const type =
      m.type === 'video' ? 'video' : m.type === 'animated_gif' ? 'animated_gif' : 'photo';
    const previewUrl = m.media_url_https || m.media_url || '';
    if (!previewUrl) continue;
    out.push({
      type,
      url: m.expanded_url || previewUrl,
      previewUrl,
      altText: m.ext_alt_text || undefined,
    });
  }
  return out;
}

function expandTcoInText(text: string, legacy: any, noteEntities: any): string {
  let out = text;
  const rawUrls: any[] = [
    ...(noteEntities?.urls || []),
    ...(legacy?.entities?.urls || []),
  ];
  for (const u of rawUrls) {
    if (u.url && u.expanded_url) {
      if (/^https?:\/\/(x|twitter)\.com\/[^/]+\/status\/\d+\/(photo|video)\//i.test(u.expanded_url)) {
        out = out.replace(u.url, '');
      } else {
        out = out.replace(u.url, u.display_url || u.expanded_url);
      }
    }
  }
  // Remove trailing t.co media links
  const mediaUrls: any[] = legacy?.extended_entities?.media || legacy?.entities?.media || [];
  for (const m of mediaUrls) {
    if (m.url) out = out.replace(m.url, '');
  }
  return cleanText(out);
}

function extractQuoted(node: any): QuotedTweet | undefined {
  const qRaw = node.quoted_status_result?.result;
  const qNode = unwrapTweetNode(qRaw);
  if (!qNode) return undefined;
  const qLegacy = qNode.legacy || {};
  const qNote = qNode.note_tweet?.note_tweet_results?.result;
  const qUser = extractUser(qNode);
  const qId = qNode.rest_id || qLegacy.id_str;
  const rawText = qNote?.text || qLegacy.full_text || '';
  return {
    id: qId,
    authorName: qUser.name,
    authorHandle: qUser.handle,
    text: expandTcoInText(rawText, qLegacy, qNote?.entity_set),
    url: `https://x.com/${qUser.handle}/status/${qId}`,
  };
}

function parseCreatedAt(dateStr?: string): number {
  if (!dateStr) return Date.now();
  const ms = Date.parse(dateStr);
  return Number.isFinite(ms) ? ms : Date.now();
}

function parseSortIndexToTs(sortIndex?: string, fallbackOrder = 0): number {
  // X uses snowflake-like sortIndex for bookmark timeline ordering
  if (sortIndex && /^\d+$/.test(sortIndex)) {
    try {
      const big = BigInt(sortIndex);
      // Wait: bookmark sortIndex is often a large 64-bit snowflake; extract ms if in range
      const maybeMs = Number((big >> 22n) + 1288834974657n);
      if (maybeMs > 1_500_000_000_000 && maybeMs < 2_200_000_000_000) {
        return maybeMs;
      }
    } catch {
      // ignore
    }
  }
  return Date.now() - fallbackOrder;
}

export function parseTweetResult(
  rawResult: any,
  options?: { sortIndex?: string; fallbackOrder?: number; nativeFolder?: string },
): Bookmark | null {
  const node = unwrapTweetNode(rawResult);
  if (!node) return null;

  const legacy = node.legacy || {};
  const id = String(node.rest_id || legacy.id_str || '');
  if (!id) return null;

  const user = extractUser(node);
  const noteResult = node.note_tweet?.note_tweet_results?.result;
  const articleResult = node.article?.article_results?.result;
  const articleTitle: string | undefined = articleResult?.title || undefined;
  const articlePreview: string | undefined = articleResult?.preview_text || undefined;

  const rawText =
    noteResult?.text ||
    articlePreview ||
    legacy.full_text ||
    '';

  const text = expandTcoInText(rawText, legacy, noteResult?.entity_set);
  const isNoteTweet = Boolean(noteResult?.text);

  const hashtagSet = new Set<string>();
  for (const h of [...(noteResult?.entity_set?.hashtags || []), ...(legacy.entities?.hashtags || [])]) {
    if (h?.text) hashtagSet.add(h.text);
  }

  const viewsRaw = node.views?.count ? Number(node.views.count) : undefined;
  const links = extractLinks(legacy, noteResult?.entity_set, articleResult);
  const media = extractMedia(legacy);
  const quoted = extractQuoted(node);

  // Pull card title/description if present
  const cardBindings = node.card?.legacy?.binding_values;
  if (Array.isArray(cardBindings) && links.length > 0) {
    const map: Record<string, string> = {};
    for (const bv of cardBindings) {
      if (bv?.key && bv?.value?.string_value) {
        map[bv.key] = bv.value.string_value;
      }
    }
    if (map.title && !links[0].title) links[0].title = map.title;
    if (map.description && !links[0].description) links[0].description = map.description;
  }

  const fullText = articleTitle && !text.startsWith(articleTitle)
    ? `${articleTitle}\n\n${text}`.trim()
    : text;

  const createdAt = parseCreatedAt(legacy.created_at);
  const bookmarkedAt = parseSortIndexToTs(options?.sortIndex, options?.fallbackOrder || 0);

  return {
    id,
    url: `https://x.com/${user.handle}/status/${id}`,
    authorName: user.name,
    authorHandle: user.handle,
    authorAvatar: user.avatar,
    authorVerified: user.verified,
    text: fullText || (media.length ? '[媒体内容]' : '[无文本内容]'),
    isNoteTweet,
    articleTitle,
    quoted,
    media,
    links,
    hashtags: Array.from(hashtagSet),
    lang: legacy.lang,
    metrics: {
      likes: Number(legacy.favorite_count || 0),
      retweets: Number(legacy.retweet_count || 0),
      replies: Number(legacy.reply_count || 0),
      bookmarks: Number(legacy.bookmark_count || 0),
      views: Number.isFinite(viewsRaw) ? viewsRaw : undefined,
    },
    createdAt,
    bookmarkedAt,
    syncedAt: Date.now(),
    nativeFolder: options?.nativeFolder,
    folderId: null,
    tags: [],
    aiStatus: 'none',
    proposal: null,
    contentHash: computeContentHash(fullText, user.handle),
    source: 'x-graphql',
  };
}

export interface XBookmarkPageMeta {
  bookmarks: Bookmark[];
  bottomCursor: string | null;
  hasBottomCursor: boolean;
  entryCount: number;
}

/**
 * Extracts both bookmarks and pagination cursor info from any X GraphQL
 * bookmark timeline response payload.
 */
export function parseXBookmarkPage(payload: any, nativeFolder?: string): XBookmarkPageMeta {
  const data = payload?.data;
  if (!data || typeof data !== 'object') {
    return { bookmarks: [], bottomCursor: null, hasBottomCursor: false, entryCount: 0 };
  }

  const instructions: any[] =
    data.bookmark_timeline_v2?.timeline?.instructions ||
    data.bookmark_timeline?.timeline?.instructions ||
    data.bookmark_collection_timeline?.timeline?.instructions ||
    data.bookmark_folder_timeline?.timeline?.instructions ||
    data.search_by_raw_query?.search_timeline?.timeline?.instructions ||
    [];

  if (!Array.isArray(instructions) || !instructions.length) {
    return { bookmarks: [], bottomCursor: null, hasBottomCursor: false, entryCount: 0 };
  }

  const results: Bookmark[] = [];
  const seen = new Set<string>();
  let idx = 0;
  let bottomCursor: string | null = null;
  let hasBottomCursor = false;
  let entryCount = 0;

  for (const ins of instructions) {
    const entries: any[] = ins?.entries || (ins?.entry ? [ins.entry] : []);
    for (const entry of entries) {
      const entryId = String(entry?.entryId || '');
      const content = entry?.content;

      // Capture bottom pagination cursor (handles TimelineAddEntries and TimelineReplaceEntry)
      if (
        content?.cursorType === 'Bottom' ||
        content?.entryType === 'TimelineTimelineCursor' && content?.cursorType === 'Bottom' ||
        /^cursor-bottom-/i.test(entryId)
      ) {
        if (typeof content?.value === 'string' && content.value.length > 0) {
          bottomCursor = content.value;
          hasBottomCursor = true;
        }
        continue;
      }

      if (entryId && !entryId.startsWith('tweet-') && !entryId.startsWith('bookmark-')) {
        if (!content?.items) continue;
      }

      const itemContents: any[] = [];
      if (content?.itemContent) {
        itemContents.push(content.itemContent);
      } else if (Array.isArray(content?.items)) {
        for (const sub of content.items) {
          if (sub?.item?.itemContent) itemContents.push(sub.item.itemContent);
        }
      }

      for (const ic of itemContents) {
        const rawTweet = ic?.tweet_results?.result;
        if (!rawTweet) continue;
        entryCount++;
        const bm = parseTweetResult(rawTweet, {
          sortIndex: entry?.sortIndex,
          fallbackOrder: idx++,
          nativeFolder,
        });
        if (bm && !seen.has(bm.id)) {
          seen.add(bm.id);
          results.push(bm);
        }
      }
    }
  }
  return { bookmarks: results, bottomCursor, hasBottomCursor, entryCount };
}

/**
 * Extracts Bookmarks from any X GraphQL bookmark timeline response payload:
 * - data.bookmark_timeline_v2.timeline.instructions
 * - data.bookmark_timeline.timeline.instructions
 * - data.bookmark_collection_timeline.timeline.instructions
 */
export function parseXBookmarkGraphQL(payload: any, nativeFolder?: string): Bookmark[] {
  return parseXBookmarkPage(payload, nativeFolder).bookmarks;
}

/**
 * Extracts folder names from BookmarkFoldersSlice responses.
 */
export function parseXBookmarkFolders(payload: any): Array<{ id: string; name: string }> {
  const items =
    payload?.data?.viewer?.user_results?.result?.bookmark_collections_slice?.items ||
    payload?.data?.bookmark_collections_slice?.items ||
    [];
  if (!Array.isArray(items)) return [];
  return items
    .map((it: any) => ({ id: String(it.id || ''), name: String(it.name || '').trim() }))
    .filter((f) => f.id && f.name);
}

/**
 * Flexible importer for external JSON arrays (Dewey export, twitter-web-exporter, XMark backup, etc.)
 */
export function normalizeImportedItem(raw: any, index = 0): Bookmark | null {
  if (!raw || typeof raw !== 'object') return null;

  const url = String(
    raw.url || raw.tweet_url || raw.link || raw.permalink || '',
  ).trim();
  const idFromUrl = url.match(/status\/(\d+)/)?.[1];
  const id = String(raw.id || raw.rest_id || raw.id_str || raw.tweet_id || idFromUrl || '').trim();
  if (!id) return null;

  const text = cleanText(
    String(raw.text || raw.full_text || raw.content || raw.body || ''),
  );
  if (!text) return null;

  const handle = String(
    raw.authorHandle || raw.screen_name || raw.handle || raw.username || raw.author_handle || 'unknown',
  )
    .replace(/^@/, '')
    .trim();

  const authorName = String(
    raw.authorName || raw.name || raw.author_name || raw.author || handle,
  ).trim();

  const createdRaw = raw.createdAt || raw.created_at || raw.posted_at;
  const createdAt =
    typeof createdRaw === 'number'
      ? createdRaw
      : typeof createdRaw === 'string' && Number.isFinite(Date.parse(createdRaw))
        ? Date.parse(createdRaw)
        : Date.now() - index * 60_000;

  const bmRaw = raw.bookmarkedAt || raw.bookmarked_at;
  const bookmarkedAt =
    typeof bmRaw === 'number'
      ? bmRaw
      : typeof bmRaw === 'string' && Number.isFinite(Date.parse(bmRaw))
        ? Date.parse(bmRaw)
        : createdAt;

  const links: BookmarkLink[] = Array.isArray(raw.links)
    ? raw.links
        .filter((l: any) => l?.url)
        .map((l: any) => ({
          url: String(l.url),
          displayUrl: String(l.displayUrl || l.url),
          title: l.title ? String(l.title) : undefined,
          description: l.description ? String(l.description) : undefined,
          domain: l.domain || safeDomain(String(l.url)),
        }))
    : [];

  const media: BookmarkMedia[] = Array.isArray(raw.media)
    ? raw.media
        .filter((m: any) => m?.previewUrl || m?.url)
        .map((m: any) => ({
          type: m.type === 'video' ? 'video' : m.type === 'animated_gif' ? 'animated_gif' : 'photo',
          url: String(m.url || m.previewUrl),
          previewUrl: String(m.previewUrl || m.url),
          altText: m.altText ? String(m.altText) : undefined,
        }))
    : [];

  const tags: string[] = Array.isArray(raw.tags)
    ? raw.tags.map((t: any) => String(t).trim()).filter(Boolean)
    : typeof raw.tags === 'string'
      ? raw.tags.split(/[,，]/).map((s: string) => s.trim()).filter(Boolean)
      : [];

  const hashtags: string[] = Array.isArray(raw.hashtags)
    ? raw.hashtags.map((t: any) => String(t).replace(/^#/, '').trim()).filter(Boolean)
    : [];

  const nativeFolder = raw.nativeFolder || raw.folder || raw.category || undefined;

  return {
    id,
    url: url || `https://x.com/${handle}/status/${id}`,
    authorName,
    authorHandle: handle,
    authorAvatar: raw.authorAvatar || raw.avatar || undefined,
    authorVerified: Boolean(raw.authorVerified),
    text,
    isNoteTweet: Boolean(raw.isNoteTweet),
    articleTitle: raw.articleTitle || undefined,
    quoted: raw.quoted?.text ? raw.quoted : undefined,
    media,
    links,
    hashtags,
    lang: raw.lang || undefined,
    metrics: {
      likes: Number(raw.metrics?.likes ?? raw.likes ?? raw.favorite_count ?? 0),
      retweets: Number(raw.metrics?.retweets ?? raw.retweets ?? raw.retweet_count ?? 0),
      replies: Number(raw.metrics?.replies ?? raw.replies ?? raw.reply_count ?? 0),
      bookmarks: Number(raw.metrics?.bookmarks ?? raw.bookmarks ?? raw.bookmark_count ?? 0),
      views: raw.metrics?.views ?? raw.views ?? undefined,
    },
    createdAt,
    bookmarkedAt,
    syncedAt: Date.now(),
    nativeFolder: typeof nativeFolder === 'string' ? nativeFolder : undefined,
    folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
    tags,
    summary: raw.summary ? String(raw.summary) : undefined,
    notes: raw.notes ? String(raw.notes) : undefined,
    favorite: Boolean(raw.favorite),
    read: Boolean(raw.read),
    locked: Boolean(raw.locked),
    aiStatus: raw.aiStatus || 'none',
    aiConfidence: typeof raw.aiConfidence === 'number' ? raw.aiConfidence : undefined,
    aiReason: raw.aiReason || undefined,
    proposal: raw.proposal || null,
    contentHash: computeContentHash(text, handle),
    source: raw.source || 'import',
  };
}
