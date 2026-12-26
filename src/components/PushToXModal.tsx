import React, { useMemo, useState } from 'react';
import { X, UploadCloud, FolderPlus, CheckCircle2, AlertCircle, RotateCcw, ArrowUpRight } from 'lucide-react';
import type { Bookmark, Folder, PushToXPlan } from '../lib/types.ts';
import { makeId } from '../lib/constants.ts';

export const PUSH_PLAN_KEY = 'xmark_ai_push_to_x_plan';

interface Props {
  open: boolean;
  bookmarks: Bookmark[];
  folders: Folder[];
  onClose: () => void;
  onStartPush: (plan: PushToXPlan) => Promise<void>;
  onResetPushMarks: () => Promise<void>;
}

/**
 * X native bookmark folder names are capped around 25 characters.
 */
function formatXFolderName(folder: Folder, includeEmoji: boolean): string {
  const base = includeEmoji ? `${folder.icon} ${folder.name}` : folder.name;
  const trimmed = base.trim().replace(/\s+/g, ' ');
  return Array.from(trimmed).slice(0, 25).join('').trim();
}

export const PushToXModal: React.FC<Props> = ({
  open,
  bookmarks,
  folders,
  onClose,
  onStartPush,
  onResetPushMarks,
}) => {
  const [includeEmoji, setIncludeEmoji] = useState(false);
  const [onlyUnsynced, setOnlyUnsynced] = useState(true);
  const [launching, setLaunching] = useState(false);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const stats = useMemo(() => {
    const categorized = bookmarks.filter((b) => b.folderId && folderMap.has(b.folderId));
    const alreadySynced = categorized.filter((b) => {
      const f = folderMap.get(b.folderId!);
      if (!f) return false;
      const target = formatXFolderName(f, includeEmoji);
      return b.syncedToXFolder === target;
    });
    const pending = onlyUnsynced
      ? categorized.filter((b) => {
          const f = folderMap.get(b.folderId!);
          if (!f) return false;
          return b.syncedToXFolder !== formatXFolderName(f, includeEmoji);
        })
      : categorized;

    const folderRows = folders
      .map((f) => {
        const xName = formatXFolderName(f, includeEmoji);
        const totalInFolder = categorized.filter((b) => b.folderId === f.id).length;
        const pendingInFolder = pending.filter((b) => b.folderId === f.id).length;
        const truncated = Array.from((includeEmoji ? `${f.icon} ${f.name}` : f.name).trim()).length > 25;
        return { folder: f, xName, totalInFolder, pendingInFolder, truncated };
      })
      .filter((r) => r.totalInFolder > 0);

    return { categorized, alreadySynced, pending, folderRows };
  }, [bookmarks, folders, folderMap, includeEmoji, onlyUnsynced]);

  if (!open) return null;

  const handleLaunch = async () => {
    if (!stats.folderRows.length) return;
    setLaunching(true);
    try {
      const plan: PushToXPlan = {
        id: makeId('push'),
        createdAt: Date.now(),
        includeEmoji,
        folders: Array.from(new Set(stats.folderRows.map((r) => r.xName))),
        items: stats.pending.map((b) => ({
          tweetId: b.id,
          folderName: formatXFolderName(folderMap.get(b.folderId!)!, includeEmoji),
          url: b.url,
        })),
      };
      await onStartPush(plan);
      onClose();
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[560px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden animate-fade-in-up flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center">
              <UploadCloud className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">同步分类到 X 原生书签文件夹</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                自动在 X 上新建对应文件夹，并将已分类书签逐条加入（需 X Premium）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Safety explanation */}
          <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 p-3.5 text-xs leading-relaxed text-[var(--text-secondary)] space-y-1">
            <div className="font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              安全说明（通过你当前登录的 X 网页界面自动点选）
            </div>
            <p>
              • 插件不会伪造凭据或绕过 X 限制，而是自动点击 X 的「+ 新建文件夹」和每条推文的「Share → Add to Folder」。<br />
              • <strong>绝不会取消原有书签</strong>；若遇到 X 菜单改版或达到限流，会自动暂停并保留已同步进度。<br />
              • 建议先同步少量分类测试确认顺畅，中途随时可点浮窗「停止」。
            </p>
          </div>

          {/* KPI */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">待同步分类</div>
              <div className="text-lg font-bold mt-0.5">{stats.folderRows.length}</div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">待写入书签</div>
              <div className="text-lg font-bold mt-0.5 text-[var(--accent)]">{stats.pending.length}</div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">已同步过</div>
              <div className="text-lg font-bold mt-0.5 text-emerald-500">{stats.alreadySynced.length}</div>
            </div>
          </div>

          {/* Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] cursor-pointer">
              <span>仅同步尚未写入的书签</span>
              <input
                type="checkbox"
                checked={onlyUnsynced}
                onChange={(e) => setOnlyUnsynced(e.target.checked)}
                className="accent-indigo-600 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] cursor-pointer">
              <span>文件夹名带 Emoji 图标</span>
              <input
                type="checkbox"
                checked={includeEmoji}
                onChange={(e) => setIncludeEmoji(e.target.checked)}
                className="accent-indigo-600 cursor-pointer"
              />
            </label>
          </div>

          {/* Folder Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <FolderPlus className="w-3.5 h-3.5" /> 将在 X 上创建/匹配的文件夹（上限 25 字符）
              </span>
              {stats.alreadySynced.length > 0 && (
                <button
                  type="button"
                  onClick={onResetPushMarks}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> 重置已同步标记
                </button>
              )}
            </div>

            {stats.folderRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)] rounded-xl border border-dashed border-[var(--border-default)]">
                暂无已分类的书签。请先运行「AI 自动分类」并将结果归入文件夹。
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {stats.folderRows.map((row) => (
                  <div
                    key={row.folder.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ background: row.folder.color }}
                      />
                      <span className="font-semibold truncate">{row.xName}</span>
                      {row.truncated && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 text-[10px] shrink-0">
                          已截断至25字
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0 inline-flex items-center gap-1">
                      {row.pendingInFolder > 0 ? (
                        <>待写入 {row.pendingInFolder} / {row.totalInFolder}</>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          已全部同步
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-default)] flex items-center justify-between gap-3">
          <span className="text-[11px] text-[var(--text-muted)]">
            点击后会跳转 X 书签页并自动开始（可随时停止）
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-[var(--border-default)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={launching || stats.folderRows.length === 0}
              onClick={handleLaunch}
              className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              前往 X 并写入分类
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
