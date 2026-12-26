import type { Bookmark, Folder } from './types.ts';

export function searchBookmarksLocal(
  bookmarks: Bookmark[],
  query: string,
  folders: Folder[],
): Bookmark[] {
  const q = query.trim().toLowerCase();
  if (!q) return bookmarks;
  const terms = q.split(/\s+/).filter(Boolean);
  const folderMap = new Map(folders.map((f) => [f.id, f.name.toLowerCase()]));

  return bookmarks.filter((b) => {
    const hay = [
      b.text,
      b.articleTitle || '',
      b.authorName,
      b.authorHandle,
      `@${b.authorHandle}`,
      b.summary || '',
      b.notes || '',
      b.quoted?.text || '',
      b.quoted?.authorHandle || '',
      b.nativeFolder || '',
      b.tags.join(' '),
      b.hashtags.join(' '),
      b.links.map((l) => `${l.title || ''} ${l.domain || ''} ${l.url}`).join(' '),
      b.folderId ? folderMap.get(b.folderId) || '' : '',
    ]
      .join(' ')
      .toLowerCase();

    return terms.every((t) => hay.includes(t));
  });
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}天前`;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatCount(n: number): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}
