import React, { useState, useEffect } from 'react';
import {
  X,
  ExternalLink,
  Copy,
  Check,
  Star,
  Lock,
  Unlock,
  Trash2,
  Plus,
  Link2,
  Sparkles,
  Heart,
  Repeat2,
  MessageCircle,
  Bookmark as BookmarkIcon,
  CheckCircle2,
} from 'lucide-react';
import type { Bookmark, Folder } from '../lib/types.ts';
import { formatCount } from '../lib/search.ts';

interface Props {
  bookmark: Bookmark | null;
  folders: Folder[];
  onClose: () => void;
  onUpdate: (id: string, patch: Partial<Bookmark>) => void;
  onDelete: (id: string) => void;
}

export const BookmarkDetailDrawer: React.FC<Props> = ({
  bookmark,
  folders,
  onClose,
  onUpdate,
  onDelete,
}) => {
  const [notes, setNotes] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setNotes(bookmark?.notes || '');
    setTagInput('');
  }, [bookmark?.id]);

  if (!bookmark) return null;

  const addTag = () => {
    const clean = tagInput.replace(/^#/, '').trim();
    if (!clean) return;
    if (!bookmark.tags.includes(clean)) {
      onUpdate(bookmark.id, { tags: [...bookmark.tags, clean] });
    }
    setTagInput('');
  };

  const removeTag = (tag: string) => {
    onUpdate(bookmark.id, { tags: bookmark.tags.filter((t) => t !== tag) });
  };

  const copyMarkdown = () => {
    const md = [
      `> ${bookmark.text}`,
      '',
      `— [${bookmark.authorName} (@${bookmark.authorHandle})](${bookmark.url})`,
      bookmark.summary ? `\n摘要：${bookmark.summary}` : '',
      bookmark.notes ? `\n笔记：${bookmark.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard.writeText(md).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="w-full max-w-[500px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-default)] shadow-2xl flex flex-col animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-sm truncate">{bookmark.authorName}</span>
            <span className="text-xs text-[var(--text-muted)] truncate">@{bookmark.authorHandle}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onUpdate(bookmark.id, { favorite: !bookmark.favorite })}
              className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer ${
                bookmark.favorite ? 'text-amber-500' : 'text-[var(--text-muted)]'
              }`}
              title="加星收藏"
            >
              <Star className="w-4 h-4" fill={bookmark.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => onUpdate(bookmark.id, { read: !bookmark.read })}
              className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer ${
                bookmark.read ? 'text-emerald-500' : 'text-[var(--text-muted)]'
              }`}
              title={bookmark.read ? '标记为未读' : '标记为已读'}
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate(bookmark.id, { locked: !bookmark.locked })}
              className={`p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer ${
                bookmark.locked ? 'text-amber-500' : 'text-[var(--text-muted)]'
              }`}
              title={bookmark.locked ? '已锁定（AI 重跑不覆盖）' : '锁定此书签分类'}
            >
              {bookmark.locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={copyMarkdown}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
              title="复制为 Markdown"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            </button>
            <a
              href={bookmark.url}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
              title="在 X 上查看原帖"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* AI Summary */}
          {(bookmark.summary || bookmark.aiReason) && (
            <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/20 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-ink)]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI 识别信息</span>
                {typeof bookmark.aiConfidence === 'number' && (
                  <span className="ml-auto text-[11px] font-medium opacity-80">
                    置信度 {Math.round(bookmark.aiConfidence * 100)}%
                  </span>
                )}
              </div>
              {bookmark.summary && (
                <p className="text-[13px] text-[var(--text-primary)] leading-relaxed">{bookmark.summary}</p>
              )}
              {bookmark.aiReason && (
                <p className="text-xs text-[var(--text-secondary)]">分类依据：{bookmark.aiReason}</p>
              )}
            </div>
          )}

          {/* Full archived text */}
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2 flex items-center justify-between">
              <span>永久存档原文（防删帖）</span>
              <span>{new Date(bookmark.createdAt).toLocaleString('zh-CN')}</span>
            </div>
            <p className="text-[14px] leading-[1.68] text-[var(--text-primary)] whitespace-pre-wrap break-words">
              {bookmark.text}
            </p>
          </div>

          {bookmark.quoted && (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
              <div className="text-xs font-semibold">
                {bookmark.quoted.authorName}{' '}
                <span className="text-[var(--text-muted)] font-normal">@{bookmark.quoted.authorHandle}</span>
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                {bookmark.quoted.text}
              </p>
            </div>
          )}

          {bookmark.links.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">关联外链</div>
              {bookmark.links.map((l, i) => (
                <a
                  key={i}
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <Link2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium truncate">{l.title || l.displayUrl}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">{l.url}</div>
                  </div>
                </a>
              ))}
            </div>
          )}

          {bookmark.media.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {bookmark.media.map((m, i) => (
                <a key={i} href={m.url} target="_blank" rel="noreferrer" className="rounded-xl overflow-hidden border border-[var(--border-default)]">
                  <img src={m.previewUrl} alt={m.altText || ''} className="w-full h-36 object-cover" />
                </a>
              ))}
            </div>
          )}

          {/* Engagement */}
          <div className="flex items-center gap-4 text-xs text-[var(--text-muted)] pt-1 border-t border-[var(--border-default)]">
            <span className="inline-flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5" /> {formatCount(bookmark.metrics.replies)}</span>
            <span className="inline-flex items-center gap-1"><Repeat2 className="w-3.5 h-3.5" /> {formatCount(bookmark.metrics.retweets)}</span>
            <span className="inline-flex items-center gap-1"><Heart className="w-3.5 h-3.5" /> {formatCount(bookmark.metrics.likes)}</span>
            <span className="inline-flex items-center gap-1"><BookmarkIcon className="w-3.5 h-3.5" /> {formatCount(bookmark.metrics.bookmarks)}</span>
          </div>

          {/* Folder assignment */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)] block">所属分类文件夹</label>
            <select
              value={bookmark.folderId || ''}
              onChange={(e) =>
                onUpdate(bookmark.id, {
                  folderId: e.target.value || null,
                  aiStatus: e.target.value ? 'categorized' : 'none',
                  proposal: null,
                })
              }
              className="w-full h-10 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">📥 未分类</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.icon} {f.name}
                </option>
              ))}
            </select>
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-[var(--text-muted)] block">标签</label>
            <div className="flex flex-wrap gap-1.5">
              {bookmark.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-subtle)] border border-[var(--border-default)]"
                >
                  #{tag}
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="输入标签后回车添加..."
                className="flex-1 h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={addTag}
                className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] hover:bg-[var(--bg-hover)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> 添加
              </button>
            </div>
          </div>

          {/* Personal Notes */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)] block">个人笔记</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== (bookmark.notes || '')) {
                  onUpdate(bookmark.id, { notes });
                }
              }}
              rows={4}
              placeholder="记录你收藏这条帖子的灵感、待办或核心观点（失焦自动保存）..."
              className="w-full p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-sm leading-relaxed outline-none focus:border-[var(--accent)] resize-y"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--border-default)] flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onDelete(bookmark.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            从本地库删除
          </button>
          <span className="text-[11px] text-[var(--text-muted)]">
            来源：{bookmark.source === 'x-graphql' ? 'X 实时捕获' : bookmark.source === 'x-dom' ? 'X 页面解析' : bookmark.source === 'sample' ? '示例书签' : '文件导入'}
          </span>
        </div>
      </div>
    </div>
  );
};
