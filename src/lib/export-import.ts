import type { Bookmark, Folder } from './types.ts';
import { normalizeImportedItem } from './x-parser.ts';

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(val: string | number | boolean | undefined): string {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportAsJSON(bookmarks: Bookmark[], folders: Folder[]) {
  const payload = {
    app: 'XMark AI',
    version: 1,
    exportedAt: new Date().toISOString(),
    folders,
    bookmarks,
  };
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(JSON.stringify(payload, null, 2), `xmark-bookmarks-${date}.json`, 'application/json;charset=utf-8');
}

export function exportAsCSV(bookmarks: Bookmark[], folders: Folder[]) {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const headers = [
    'ID',
    'Folder',
    'Tags',
    'Author',
    'Handle',
    'Text',
    'Summary',
    'Links',
    'Notes',
    'Likes',
    'Retweets',
    'Bookmarks',
    'URL',
    'CreatedAt',
  ];
  const rows = bookmarks.map((b) => [
    b.id,
    b.folderId ? folderMap.get(b.folderId) || '' : '',
    b.tags.join('; '),
    b.authorName,
    `@${b.authorHandle}`,
    b.text,
    b.summary || '',
    b.links.map((l) => l.url).join('; '),
    b.notes || '',
    b.metrics.likes,
    b.metrics.retweets,
    b.metrics.bookmarks,
    b.url,
    new Date(b.createdAt).toISOString(),
  ]);
  // UTF-8 BOM ensures Excel opens Chinese text cleanly without mojibake
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(csv, `xmark-bookmarks-${date}.csv`, 'text/csv;charset=utf-8');
}

export function buildMarkdown(bookmarks: Bookmark[], folders: Folder[]): string {
  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const groups = new Map<string, Bookmark[]>();
  for (const b of bookmarks) {
    const key = b.folderId || '__uncategorized__';
    const arr = groups.get(key) || [];
    arr.push(b);
    groups.set(key, arr);
  }

  const lines: string[] = [
    `# X 书签知识库导出`,
    ``,
    `> 导出时间：${new Date().toLocaleString('zh-CN')} · 共 ${bookmarks.length} 条书签`,
    ``,
  ];

  const orderedKeys = [
    ...folders.map((f) => f.id).filter((id) => groups.has(id)),
    ...(groups.has('__uncategorized__') ? ['__uncategorized__'] : []),
  ];

  for (const key of orderedKeys) {
    const folder = folderMap.get(key);
    const title = folder ? `${folder.icon} ${folder.name}` : '📥 未分类';
    const items = groups.get(key) || [];
    lines.push(`## ${title} (${items.length})`, ``);
    for (const b of items) {
      const tagStr = b.tags.length ? ` · ${b.tags.map((t) => `\`#${t}\``).join(' ')}` : '';
      lines.push(`### [${b.authorName} (@${b.authorHandle})](${b.url})${tagStr}`);
      if (b.summary) lines.push(`> **摘要**：${b.summary}`);
      lines.push(``, b.text, ``);
      if (b.links.length) {
        lines.push(`**链接**：${b.links.map((l) => `[${l.title || l.domain || l.displayUrl}](${l.url})`).join(' · ')}`);
      }
      if (b.notes) lines.push(`**我的笔记**：${b.notes}`);
      lines.push(``, `---`, ``);
    }
  }
  return lines.join('\n');
}

export function exportAsMarkdown(bookmarks: Bookmark[], folders: Folder[]) {
  const md = buildMarkdown(bookmarks, folders);
  const date = new Date().toISOString().slice(0, 10);
  downloadBlob(md, `xmark-bookmarks-${date}.md`, 'text/markdown;charset=utf-8');
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  return rows;
}

export function parseImportFile(
  filename: string,
  content: string,
): { bookmarks: Bookmark[]; folders: Folder[] } {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) {
    const rows = parseCsvLines(content);
    if (rows.length < 2) return { bookmarks: [], folders: [] };
    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const bookmarks: Bookmark[] = [];
    for (let i = 1; i < rows.length; i++) {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = rows[i][idx] ?? '';
      });
      const norm = normalizeImportedItem(
        {
          id: obj.id || obj.tweet_id,
          url: obj.url || obj.tweet_url || obj.link,
          text: obj.text || obj.full_text || obj.content || obj.tweet,
          authorName: obj.author || obj.name || obj.author_name,
          authorHandle: obj.handle || obj.username || obj.screen_name,
          nativeFolder: obj.folder || obj.category,
          tags: obj.tags,
          summary: obj.summary,
          notes: obj.notes,
          likes: obj.likes,
          retweets: obj.retweets,
          bookmarks: obj.bookmarks,
          createdAt: obj.createdat || obj.created_at || obj.date,
        },
        i,
      );
      if (norm) bookmarks.push(norm);
    }
    return { bookmarks, folders: [] };
  }

  // JSON format
  const data = JSON.parse(content);
  const rawFolders: Folder[] = Array.isArray(data?.folders) ? data.folders : [];
  const rawList: any[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.bookmarks)
      ? data.bookmarks
      : Array.isArray(data?.tweets)
        ? data.tweets
        : [];
  const bookmarks = rawList
    .map((it, idx) => normalizeImportedItem(it, idx))
    .filter((b): b is Bookmark => Boolean(b));
  return { bookmarks, folders: rawFolders };
}
