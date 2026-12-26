import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Flame, Users, Download, ExternalLink } from 'lucide-react';
import type { Bookmark, Folder } from '../lib/types.ts';
import { exportAsMarkdown } from '../lib/export-import.ts';
import { formatCount, formatRelativeTime } from '../lib/search.ts';

interface Props {
  bookmarks: Bookmark[];
  folders: Folder[];
  onOpenDetail: (b: Bookmark) => void;
  onToggleRead: (b: Bookmark) => void;
}

export const DigestView: React.FC<Props> = ({ bookmarks, folders, onOpenDetail, onToggleRead }) => {
  const [rangeDays, setRangeDays] = useState<7 | 30 | 365>(30);

  const recent = useMemo(() => {
    const cutoff = Date.now() - rangeDays * 86400_000;
    return bookmarks.filter((b) => (b.bookmarkedAt || b.syncedAt) >= cutoff);
  }, [bookmarks, rangeDays]);

  const unread = useMemo(() => recent.filter((b) => !b.read), [recent]);

  const topAuthors = useMemo(() => {
    const map = new Map<string, { handle: string; name: string; count: number }>();
    for (const b of recent) {
      const prev = map.get(b.authorHandle);
      if (prev) prev.count++;
      else map.set(b.authorHandle, { handle: b.authorHandle, name: b.authorName, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 6);
  }, [recent]);

  const byFolder = useMemo(() => {
    const folderMap = new Map(folders.map((f) => [f.id, f]));
    const groups = new Map<string, { folder?: Folder; items: Bookmark[] }>();
    for (const b of recent) {
      const key = b.folderId || '__uncat__';
      const g = groups.get(key) || { folder: b.folderId ? folderMap.get(b.folderId) : undefined, items: [] };
      g.items.push(b);
      groups.set(key, g);
    }
    return Array.from(groups.values()).sort((a, b) => b.items.length - a.items.length);
  }, [recent, folders]);

  const topGems = useMemo(
    () => [...recent].sort((a, b) => b.metrics.likes + b.metrics.bookmarks - (a.metrics.likes + a.metrics.bookmarks)).slice(0, 5),
    [recent],
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent)]" />
            智能阅读摘要（Smart Digest）
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            参考 Tweetsmash Digest：帮你定期消化收藏、摆脱“只藏不看”的松鼠症。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] text-xs">
            {([7, 30, 365] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setRangeDays(d)}
                className={`px-3 py-1 rounded-lg font-medium cursor-pointer ${
                  rangeDays === d
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {d === 7 ? '近 7 天' : d === 30 ? '近 30 天' : '全部'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => exportAsMarkdown(recent, folders)}
            className="h-8 px-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            导出简报
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">本期收藏</div>
          <div className="text-2xl font-bold mt-1">{recent.length}</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">待阅读消化</div>
          <div className="text-2xl font-bold mt-1 text-amber-500">{unread.length}</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">覆盖主题分类</div>
          <div className="text-2xl font-bold mt-1 text-[var(--accent)]">{byFolder.length}</div>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">消化率</div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">
            {recent.length ? Math.round(((recent.length - unread.length) / recent.length) * 100) : 0}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top Gems */}
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-orange-500" /> 高热度精选 Top 5
          </h3>
          <div className="space-y-2">
            {topGems.map((b) => (
              <div
                key={b.id}
                onClick={() => onOpenDetail(b)}
                className="p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] cursor-pointer flex items-start gap-3 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold">{b.authorName}</span>
                    <span className="text-[var(--text-muted)]">@{b.authorHandle}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">· {formatRelativeTime(b.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-[13px] text-[var(--text-secondary)] line-clamp-2">{b.text}</p>
                  <div className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    ❤️ {formatCount(b.metrics.likes)} · 🔖 {formatCount(b.metrics.bookmarks)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => onToggleRead(b)}
                    className={`p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer ${
                      b.read ? 'text-emerald-500' : 'text-[var(--text-muted)]'
                    }`}
                    title={b.read ? '标记未读' : '标记已读'}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                  <a href={b.url} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                    <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Authors + Topic breakdown */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Users className="w-4 h-4 text-sky-500" /> 高频收藏作者
            </h3>
            {topAuthors.map((a) => (
              <div key={a.handle} className="flex items-center justify-between text-xs py-1">
                <div className="min-w-0">
                  <span className="font-semibold">{a.name}</span>{' '}
                  <span className="text-[var(--text-muted)]">@{a.handle}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] font-semibold">{a.count}</span>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5">
            <h3 className="text-sm font-bold">主题分布</h3>
            {byFolder.slice(0, 8).map((g, i) => {
              const pct = recent.length ? Math.round((g.items.length / recent.length) * 100) : 0;
              return (
                <div key={i} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium">
                      {g.folder ? `${g.folder.icon} ${g.folder.name}` : '📥 未分类'}
                    </span>
                    <span className="text-[var(--text-muted)]">{g.items.length} 条 ({pct}%)</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        background: g.folder?.color || '#94A3B8',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
