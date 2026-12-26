import React, { useState, useRef, useEffect } from 'react';
import {
  Bookmark as BookmarkIcon,
  ExternalLink,
  Heart,
  Lock,
  MessageCircle,
  Repeat2,
  Star,
  Check,
  ChevronDown,
  FolderPlus,
  Sparkles,
  FileText,
  Link2,
  CheckCircle2,
} from 'lucide-react';
import type { Bookmark, Folder } from '../lib/types.ts';
import { formatCount, formatRelativeTime } from '../lib/search.ts';

interface Props {
  bookmark: Bookmark;
  folder?: Folder;
  folders: Folder[];
  layout: 'grid' | 'list';
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onOpenDetail: (bookmark: Bookmark) => void;
  onAssignFolder: (bookmarkId: string, folderId: string | null) => void;
  onToggleFavorite: (bookmark: Bookmark) => void;
  onToggleRead: (bookmark: Bookmark) => void;
  onTagClick: (tag: string) => void;
  onCreateFolderFromCard: () => void;
}

export const BookmarkCard: React.FC<Props> = ({
  bookmark,
  folder,
  folders,
  layout,
  selected,
  onToggleSelect,
  onOpenDetail,
  onAssignFolder,
  onToggleFavorite,
  onToggleRead,
  onTagClick,
  onCreateFolderFromCard,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const initial = (bookmark.authorName || bookmark.authorHandle || '?').slice(0, 1).toUpperCase();
  const isStaged = bookmark.aiStatus === 'staged' && bookmark.proposal;

  const avatarEl =
    bookmark.authorAvatar && !imgErr ? (
      <img
        src={bookmark.authorAvatar}
        alt={bookmark.authorName}
        onError={() => setImgErr(true)}
        className="w-8 h-8 rounded-full object-cover shrink-0 border border-[var(--border-default)]"
      />
    ) : (
      <div
        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white select-none"
        style={{
          background: folder?.color || 'linear-gradient(135deg, #4F46E5, #0EA5E9)',
        }}
      >
        {initial}
      </div>
    );

  const folderPicker = (
    <div className="relative" ref={menuRef} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer max-w-[168px]"
        style={
          folder
            ? {
                background: `${folder.color}16`,
                borderColor: `${folder.color}40`,
                color: folder.color,
              }
            : {
                background: 'var(--bg-subtle)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-muted)',
              }
        }
        title="点击快速切换分类"
      >
        <span className="shrink-0">{folder ? folder.icon : '📥'}</span>
        <span className="truncate">{folder ? folder.name : '未分类'}</span>
        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
      </button>

      {menuOpen && (
        <div className="absolute left-0 bottom-full mb-1.5 w-48 max-h-60 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl p-1 z-30 animate-fade-in-up">
          <button
            type="button"
            onClick={() => {
              onAssignFolder(bookmark.id, null);
              setMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left hover:bg-[var(--bg-hover)] cursor-pointer ${
              !bookmark.folderId ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            <span>📥</span>
            <span className="flex-1 truncate">未分类</span>
            {!bookmark.folderId && <Check className="w-3.5 h-3.5" />}
          </button>
          <div className="my-1 border-t border-[var(--border-default)]" />
          {folders.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                onAssignFolder(bookmark.id, f.id);
                setMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              <span>{f.icon}</span>
              <span className="flex-1 truncate">{f.name}</span>
              {bookmark.folderId === f.id && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
            </button>
          ))}
          <div className="my-1 border-t border-[var(--border-default)]" />
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onCreateFolderFromCard();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>新建分类文件夹</span>
          </button>
        </div>
      )}
    </div>
  );

  if (layout === 'list') {
    return (
      <div
        onClick={() => onOpenDetail(bookmark)}
        className={`group flex items-start gap-3 px-4 py-3 rounded-xl border transition-all cursor-pointer ${
          selected
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
            : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
        }`}
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(bookmark.id)}
          onClick={(e) => e.stopPropagation()}
          className="mt-2 accent-indigo-600 rounded cursor-pointer shrink-0"
        />
        {avatarEl}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-[13px] text-[var(--text-primary)] truncate">
              {bookmark.authorName}
            </span>
            <span className="text-xs text-[var(--text-muted)]">@{bookmark.authorHandle}</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              · {formatRelativeTime(bookmark.createdAt)}
            </span>
            {bookmark.locked && (
              <Lock className="w-3 h-3 text-amber-500" />
            )}
            {isStaged && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Sparkles className="w-2.5 h-2.5" />
                待审核 → {bookmark.proposal?.suggestedFolderName}
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
            {bookmark.text}
          </p>
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            {folderPicker}
            {bookmark.tags.slice(0, 3).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTagClick(tag);
                }}
                className="px-1.5 py-0.5 rounded-md text-[11px] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                #{tag}
              </button>
            ))}
            {bookmark.links[0] && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                <Link2 className="w-3 h-3 shrink-0" />
                {bookmark.links[0].domain || bookmark.links[0].displayUrl}
              </span>
            )}
          </div>
        </div>
        <div
          className="flex items-center gap-1 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onToggleFavorite(bookmark)}
            className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer ${
              bookmark.favorite ? 'text-amber-500' : 'text-[var(--text-muted)]'
            }`}
            title="加星收藏"
          >
            <Star className="w-4 h-4" fill={bookmark.favorite ? 'currentColor' : 'none'} />
          </button>
          <a
            href={bookmark.url}
            target="_blank"
            rel="noreferrer"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            title="在 X 上打开原帖"
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => onOpenDetail(bookmark)}
      className={`group flex flex-col rounded-2xl border transition-all duration-150 cursor-pointer bg-[var(--bg-surface)] ${
        selected
          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/20'
          : 'border-[var(--border-default)] hover:border-[var(--border-strong)] hover:shadow-md'
      } ${bookmark.read ? 'opacity-85' : ''}`}
    >
      {/* Header */}
      <div className="flex items-start gap-2.5 px-4 pt-3.5 pb-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(bookmark.id)}
          onClick={(e) => e.stopPropagation()}
          className={`mt-2 accent-indigo-600 rounded cursor-pointer shrink-0 transition-opacity ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        />
        {avatarEl}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="font-semibold text-[13px] text-[var(--text-primary)] truncate">
              {bookmark.authorName}
            </span>
            {bookmark.locked && (
              <Lock className="w-3 h-3 text-amber-500 shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="truncate">@{bookmark.authorHandle}</span>
            <span>·</span>
            <span className="shrink-0">{formatRelativeTime(bookmark.createdAt)}</span>
          </div>
        </div>
        <div
          className="flex items-center gap-0.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onToggleFavorite(bookmark)}
            className={`p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer transition-colors ${
              bookmark.favorite ? 'text-amber-500' : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100'
            }`}
            title="加星收藏"
          >
            <Star className="w-3.5 h-3.5" fill={bookmark.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={() => onToggleRead(bookmark)}
            className={`p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer transition-colors ${
              bookmark.read ? 'text-emerald-500' : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100'
            }`}
            title={bookmark.read ? '标记为未读' : '标记为已读'}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
          </button>
          <a
            href={bookmark.url}
            target="_blank"
            rel="noreferrer"
            className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-0 group-hover:opacity-100 transition-opacity"
            title="在 X 上打开原帖"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 pb-3 flex-1 flex flex-col gap-2">
        {bookmark.summary && (
          <div className="text-[11.5px] leading-snug px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)] flex items-start gap-1.5">
            <Sparkles className="w-3 h-3 mt-0.5 shrink-0" />
            <span className="line-clamp-2">{bookmark.summary}</span>
          </div>
        )}

        {bookmark.articleTitle && (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
            <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="truncate">{bookmark.articleTitle}</span>
          </div>
        )}

        <p className="text-[13px] leading-[1.55] text-[var(--text-secondary)] whitespace-pre-wrap break-words line-clamp-6">
          {bookmark.text}
        </p>

        {/* Quoted Tweet */}
        {bookmark.quoted && (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5 text-xs">
            <div className="font-medium text-[var(--text-primary)] truncate">
              {bookmark.quoted.authorName}{' '}
              <span className="text-[var(--text-muted)] font-normal">
                @{bookmark.quoted.authorHandle}
              </span>
            </div>
            <p className="mt-1 text-[var(--text-secondary)] line-clamp-2">
              {bookmark.quoted.text}
            </p>
          </div>
        )}

        {/* Link card */}
        {bookmark.links.length > 0 && (
          <a
            href={bookmark.links[0].url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-hover)] transition-colors text-xs min-w-0"
          >
            <Link2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-[var(--text-primary)] truncate">
                {bookmark.links[0].title || bookmark.links[0].displayUrl}
              </div>
              {bookmark.links[0].domain && (
                <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                  {bookmark.links[0].domain}
                </div>
              )}
            </div>
          </a>
        )}

        {/* Media preview */}
        {bookmark.media.length > 0 && bookmark.media[0].previewUrl && (
          <div
            className={`grid gap-1 rounded-xl overflow-hidden border border-[var(--border-default)] ${
              bookmark.media.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {bookmark.media.slice(0, 2).map((m, i) => (
              <img
                key={i}
                src={m.previewUrl}
                alt={m.altText || ''}
                loading="lazy"
                className="w-full h-32 object-cover bg-[var(--bg-subtle)]"
              />
            ))}
          </div>
        )}

        {/* Staged proposal hint */}
        {isStaged && (
          <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/12 border border-amber-500/30 text-[11px] font-medium text-amber-700 dark:text-amber-300 w-fit">
            <Sparkles className="w-3 h-3" />
            <span>
              AI 建议：{bookmark.proposal!.isNewFolder ? '新建 ' : ''}
              {bookmark.proposal!.suggestedFolderName}
            </span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-[var(--border-default)] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          {folderPicker}
          {bookmark.tags.slice(0, 2).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTagClick(tag);
              }}
              className="px-1.5 py-0.5 rounded-md text-[10.5px] bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer truncate max-w-[96px]"
            >
              #{tag}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[10.5px] text-[var(--text-muted)] shrink-0">
          {bookmark.metrics.replies > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <MessageCircle className="w-3 h-3" />
              {formatCount(bookmark.metrics.replies)}
            </span>
          )}
          {bookmark.metrics.retweets > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <Repeat2 className="w-3 h-3" />
              {formatCount(bookmark.metrics.retweets)}
            </span>
          )}
          {bookmark.metrics.likes > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <Heart className="w-3 h-3" />
              {formatCount(bookmark.metrics.likes)}
            </span>
          )}
          {bookmark.metrics.bookmarks > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <BookmarkIcon className="w-3 h-3" />
              {formatCount(bookmark.metrics.bookmarks)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
