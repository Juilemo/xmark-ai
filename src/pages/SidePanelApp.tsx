import React, { useEffect, useMemo, useState } from 'react';
import { Search, Sparkles, ExternalLink, Maximize2, Bookmark as BookmarkIcon } from 'lucide-react';
import { getAllBookmarks, getAllFolders, subscribeDbChanges, updateBookmark } from '../lib/db.ts';
import { applyTheme, loadSettings } from '../lib/settings.ts';
import { formatRelativeTime, searchBookmarksLocal } from '../lib/search.ts';
import type { Bookmark, Folder } from '../lib/types.ts';

export const SidePanelApp: React.FC = () => {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [query, setQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('all');

  const refresh = async () => {
    const [bms, fls, s] = await Promise.all([
      getAllBookmarks(),
      getAllFolders(),
      loadSettings(),
    ]);
    setBookmarks(bms);
    setFolders(fls);
    applyTheme(s.theme);
  };

  useEffect(() => {
    refresh();
    return subscribeDbChanges(refresh);
  }, []);

  const visible = useMemo(() => {
    let list = bookmarks;
    if (folderFilter === 'uncat') list = list.filter((b) => !b.folderId);
    else if (folderFilter !== 'all') list = list.filter((b) => b.folderId === folderFilter);
    return searchBookmarksLocal(list, query, folders).slice(0, 80);
  }, [bookmarks, folderFilter, query, folders]);

  const uncatCount = bookmarks.filter((b) => !b.folderId).length;

  const openDashboard = (hash?: string) => {
    chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD', hash });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Sticky header */}
      <header className="sticky top-0 z-10 p-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <BookmarkIcon className="w-4 h-4 text-[var(--accent)]" fill="currentColor" />
            <span>XMark AI</span>
            <span className="text-[11px] font-medium text-[var(--text-muted)]">({bookmarks.length})</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openDashboard('classify')}
              className="h-7 px-2.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              AI 分类{uncatCount > 0 ? ` (${uncatCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => openDashboard()}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
              title="打开完整工作台"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索书签、作者、标签..."
            className="w-full h-8 pl-8 pr-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setFolderFilter('all')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer ${
              folderFilter === 'all' ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => setFolderFilter('uncat')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer ${
              folderFilter === 'uncat' ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            未分类 ({uncatCount})
          </button>
          {folders.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFolderFilter(f.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer ${
                folderFilter === f.id ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {f.icon} {f.name}
            </button>
          ))}
        </div>
      </header>

      {/* List */}
      <main className="flex-1 p-2.5 space-y-2 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--text-muted)]">
            暂无匹配书签，打开 x.com/i/bookmarks 滚动即可自动捕获
          </div>
        ) : (
          visible.map((b) => (
            <div
              key={b.id}
              className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-semibold">{b.authorName}</span>{' '}
                  <span className="text-[var(--text-muted)]">@{b.authorHandle}</span>
                </div>
                <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                  {formatRelativeTime(b.createdAt)}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-4">
                {b.text}
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                <select
                  value={b.folderId || ''}
                  onChange={async (e) => {
                    await updateBookmark(b.id, {
                      folderId: e.target.value || null,
                      aiStatus: e.target.value ? 'categorized' : 'none',
                      proposal: null,
                    });
                    await refresh();
                  }}
                  className="h-7 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] max-w-[180px] outline-none"
                >
                  <option value="">📥 未分类</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.icon} {f.name}
                    </option>
                  ))}
                </select>
                <a
                  href={b.url}
                  target="_blank"
                  rel="noreferrer"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  title="打开原帖"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ))
        )}
      </main>
    </div>
  );
};
