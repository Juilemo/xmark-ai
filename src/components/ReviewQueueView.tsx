import React, { useState, useMemo } from 'react';
import { Check, CheckCheck, Sparkles, X, Trash2, Edit2 } from 'lucide-react';
import type { Bookmark, Folder } from '../lib/types.ts';

interface Props {
  bookmarks: Bookmark[];
  folders: Folder[];
  minConfidenceDefault: number;
  onAcceptBatch: (
    items: Array<{ bookmark: Bookmark; targetFolderName: string; isNew: boolean; icon?: string; color?: string; description?: string }>,
  ) => Promise<void>;
  onRejectIds: (ids: string[]) => Promise<void>;
  onOpenDetail: (b: Bookmark) => void;
  onStartClassify: () => void;
}

export const ReviewQueueView: React.FC<Props> = ({
  bookmarks,
  folders,
  minConfidenceDefault,
  onAcceptBatch,
  onRejectIds,
  onOpenDetail,
  onStartClassify,
}) => {
  const staged = useMemo(
    () => bookmarks.filter((b) => b.aiStatus === 'staged' && b.proposal),
    [bookmarks],
  );
  const [minConf, setMinConf] = useState(minConfidenceDefault);
  const [renamedFolders, setRenamedFolders] = useState<Record<string, string>>({});
  const [overrideTarget, setOverrideTarget] = useState<Record<string, string>>({});
  const [editingNewName, setEditingNewName] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const getEffectiveTargetName = (b: Bookmark) => {
    const manual = overrideTarget[b.id];
    if (manual) return manual;
    const orig = b.proposal!.suggestedFolderName;
    return renamedFolders[orig] || orig;
  };

  // Unique newly proposed folders
  const proposedNewFolders = useMemo(() => {
    const map = new Map<
      string,
      { origName: string; name: string; count: number; icon: string; color: string; description: string }
    >();
    const existingNames = new Set(folders.map((f) => f.name.toLowerCase()));
    for (const b of staged) {
      const p = b.proposal!;
      if (!p.isNewFolder) continue;
      const eff = renamedFolders[p.suggestedFolderName] || p.suggestedFolderName;
      if (existingNames.has(eff.toLowerCase())) continue;
      const prev = map.get(p.suggestedFolderName);
      if (prev) {
        prev.count++;
      } else {
        map.set(p.suggestedFolderName, {
          origName: p.suggestedFolderName,
          name: eff,
          count: 1,
          icon: p.newFolderMeta?.icon || '🗂️',
          color: p.newFolderMeta?.color || '#4F46E5',
          description: p.newFolderMeta?.description || '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [staged, folders, renamedFolders]);

  const highConfItems = staged.filter((b) => (b.proposal?.confidence ?? 0) >= minConf);

  const acceptList = async (list: Bookmark[]) => {
    if (!list.length) return;
    const existingNames = new Set(folders.map((f) => f.name.toLowerCase()));
    const payload = list.map((b) => {
      const p = b.proposal!;
      const targetName = getEffectiveTargetName(b);
      const isNew = !existingNames.has(targetName.toLowerCase());
      return {
        bookmark: b,
        targetFolderName: targetName,
        isNew,
        icon: p.newFolderMeta?.icon,
        color: p.newFolderMeta?.color,
        description: p.newFolderMeta?.description,
      };
    });
    await onAcceptBatch(payload);
  };

  if (!staged.length) {
    return (
      <div className="flex flex-col items-center justify-center py-24 px-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] flex items-center justify-center text-[var(--accent)] mb-3">
          <CheckCheck className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold">待审核队列已清空</h3>
        <p className="text-sm text-[var(--text-muted)] mt-1 max-w-md">
          运行「AI 自动分类（审核确认模式）」后，大模型新建的分类与归档建议会出现在这里供你快速把关。
        </p>
        <button
          type="button"
          onClick={onStartClassify}
          className="mt-5 h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          立即运行 AI 分类
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top control bar */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              待审核 AI 分类建议（{staged.length} 条）
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              参考 Dewey 审核流：你可以先重命名建议的新分类，调整单条归属，再批量一键采纳。
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] text-xs">
              <span className="text-[var(--text-muted)]">高置信阈值</span>
              <input
                type="range"
                min={0.5}
                max={0.95}
                step={0.05}
                value={minConf}
                onChange={(e) => setMinConf(Number(e.target.value))}
                className="w-20 accent-indigo-600 cursor-pointer"
              />
              <span className="font-bold w-9">{Math.round(minConf * 100)}%</span>
            </div>
            <button
              type="button"
              disabled={!highConfItems.length}
              onClick={() => acceptList(highConfItems)}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              采纳高置信 ({highConfItems.length})
            </button>
            <button
              type="button"
              onClick={() => acceptList(staged)}
              className="h-9 px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              全部采纳 ({staged.length})
            </button>
            <button
              type="button"
              onClick={() => onRejectIds(staged.map((b) => b.id))}
              className="h-9 px-3 rounded-xl border border-[var(--border-default)] hover:bg-red-500/10 hover:text-red-500 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              清空
            </button>
          </div>
        </div>

        {/* New folders preview chips */}
        {proposedNewFolders.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-default)] space-y-2">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">
              即将自动新建的分类（点击可重命名）：
            </div>
            <div className="flex flex-wrap gap-2">
              {proposedNewFolders.map((nf) => (
                <div
                  key={nf.origName}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-medium"
                  style={{
                    background: `${nf.color}14`,
                    borderColor: `${nf.color}40`,
                    color: nf.color,
                  }}
                >
                  <span>{nf.icon}</span>
                  {editingNewName === nf.origName ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onBlur={() => {
                        if (editingValue.trim()) {
                          setRenamedFolders((prev) => ({
                            ...prev,
                            [nf.origName]: editingValue.trim(),
                          }));
                        }
                        setEditingNewName(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (editingValue.trim()) {
                            setRenamedFolders((prev) => ({
                              ...prev,
                              [nf.origName]: editingValue.trim(),
                            }));
                          }
                          setEditingNewName(null);
                        }
                      }}
                      className="w-28 bg-white/80 dark:bg-black/30 rounded px-1 outline-none text-[var(--text-primary)]"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNewName(nf.origName);
                        setEditingValue(nf.name);
                      }}
                      className="inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{nf.name}</span>
                      <Edit2 className="w-2.5 h-2.5 opacity-60" />
                    </button>
                  )}
                  <span className="px-1.5 rounded-md bg-white/60 dark:bg-black/25 text-[10px] font-bold">
                    +{nf.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Review rows */}
      <div className="space-y-2">
        {staged.map((b) => {
          const p = b.proposal!;
          const effName = getEffectiveTargetName(b);
          const confPct = Math.round(p.confidence * 100);
          const confColor =
            confPct >= 80
              ? 'text-emerald-600 bg-emerald-500/12'
              : confPct >= 65
                ? 'text-amber-600 bg-amber-500/12'
                : 'text-red-500 bg-red-500/12';

          const allTargetOptions = Array.from(
            new Set([
              effName,
              ...folders.map((f) => f.name),
              ...proposedNewFolders.map((nf) => nf.name),
            ]),
          );

          return (
            <div
              key={b.id}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 flex flex-col sm:flex-row sm:items-center gap-3 hover:border-[var(--border-strong)] transition-colors"
            >
              <div
                onClick={() => onOpenDetail(b)}
                className="min-w-0 flex-1 cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold">{b.authorName}</span>
                  <span className="text-[var(--text-muted)]">@{b.authorHandle}</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${confColor}`}>
                    置信 {confPct}%
                  </span>
                  {p.isNewFolder && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                      新建分类
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)] line-clamp-2">
                  {b.text}
                </p>
                <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-muted)]">
                  {p.reason && <span>💡 {p.reason}</span>}
                  {p.tags.map((t) => (
                    <span key={t} className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)]">#{t}</span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={effName}
                  onChange={(e) =>
                    setOverrideTarget((prev) => ({ ...prev, [b.id]: e.target.value }))
                  }
                  className="h-8 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium outline-none focus:border-[var(--accent)] max-w-[168px]"
                >
                  {allTargetOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => acceptList([b])}
                  className="h-8 w-8 rounded-lg bg-emerald-600/15 text-emerald-600 hover:bg-emerald-600 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  title="采纳此建议"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onRejectIds([b.id])}
                  className="h-8 w-8 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:bg-red-500/15 hover:text-red-500 flex items-center justify-center cursor-pointer transition-colors"
                  title="忽略此建议"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
