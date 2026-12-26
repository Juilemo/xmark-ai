import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Sparkles,
  Zap,
  ShieldCheck,
  Pause,
  Play,
  Square,
  CheckCircle2,
  AlertTriangle,
  Settings2,
  ArrowRight,
} from 'lucide-react';
import type {
  Bookmark,
  ClassificationProgress,
  ClassificationRule,
  Folder,
  LLMSettings,
} from '../lib/types.ts';
import { runClassificationJob } from '../lib/classifier.ts';

interface Props {
  open: boolean;
  bookmarks: Bookmark[];
  filteredBookmarks: Bookmark[];
  selectedIds: Set<string>;
  folders: Folder[];
  rules: ClassificationRule[];
  settings: LLMSettings;
  onUpdateSettings: (patch: Partial<LLMSettings>) => Promise<void>;
  onBatchCommitted: (updatedBookmarks: Bookmark[], createdFolders: Folder[]) => Promise<void>;
  onRuleHit: (ruleId: string, count: number) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  onGoToReview: () => void;
}

type Scope = 'uncategorized' | 'filtered' | 'selected' | 'all';

export const ClassifyModal: React.FC<Props> = ({
  open,
  bookmarks,
  filteredBookmarks,
  selectedIds,
  folders,
  rules,
  settings,
  onUpdateSettings,
  onBatchCommitted,
  onRuleHit,
  onClose,
  onOpenSettings,
  onGoToReview,
}) => {
  const [scope, setScope] = useState<Scope>(
    selectedIds.size > 0 ? 'selected' : 'uncategorized',
  );
  const [progress, setProgress] = useState<ClassificationProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    if (open && !running && !progress) {
      setScope(selectedIds.size > 0 ? 'selected' : 'uncategorized');
    }
  }, [open, selectedIds.size, running, progress]);

  if (!open) return null;

  const uncategorized = bookmarks.filter((b) => !b.folderId && !b.locked);
  const unlockedAll = bookmarks.filter((b) => !b.locked);
  const unlockedFiltered = filteredBookmarks.filter((b) => !b.locked);
  const unlockedSelected = bookmarks.filter((b) => selectedIds.has(b.id) && !b.locked);

  const scopeItems =
    scope === 'selected'
      ? unlockedSelected
      : scope === 'filtered'
        ? unlockedFiltered
        : scope === 'all'
          ? unlockedAll
          : uncategorized;

  const needsKey =
    settings.presetId !== 'ollama' &&
    settings.presetId !== 'custom' &&
    !settings.apiKey.trim();

  const estimatedBatches = Math.max(1, Math.ceil(scopeItems.length / Math.max(1, settings.batchSize)));

  const handleStart = async () => {
    if (!scopeItems.length) return;
    if (needsKey) {
      onClose();
      onOpenSettings();
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);

    try {
      await runClassificationJob(
        {
          bookmarks: scopeItems,
          existingFolders: folders,
          rules,
          settings,
          signal: ctrl.signal,
          isPaused: () => pausedRef.current,
        },
        {
          onProgress: (p) => setProgress({ ...p }),
          onBatchCommitted,
          onRuleHit,
        },
      );
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const togglePause = () => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  };

  const handleStop = () => {
    pausedRef.current = false;
    setPaused(false);
    abortRef.current?.abort();
  };

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;
  const remaining = progress ? Math.max(0, progress.total - progress.processed) : 0;
  const etaSec =
    progress && progress.itemsPerSec > 0 && remaining > 0
      ? Math.ceil(remaining / progress.itemsPerSec)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden animate-fade-in-up flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center text-white">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">AI 极速批量自动分类</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                微批次并发引擎 · {settings.model} · 预计 {estimatedBatches} 次请求
              </p>
            </div>
          </div>
          {!running && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {needsKey && !progress && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>尚未配置 {settings.presetId.toUpperCase()} API Key，请先填入 Key 即可高速分类</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                去配置
              </button>
            </div>
          )}

          {!progress ? (
            <>
              {/* Scope */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-muted)]">选择分类范围（已锁定书签自动跳过）</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'uncategorized' as Scope, label: '仅未分类书签', count: uncategorized.length },
                    { key: 'filtered' as Scope, label: '当前筛选结果', count: unlockedFiltered.length },
                    { key: 'selected' as Scope, label: '当前勾选书签', count: unlockedSelected.length },
                    { key: 'all' as Scope, label: '全部重新分类', count: unlockedAll.length },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setScope(opt.key)}
                      className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                        scope === opt.key
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="font-bold">{opt.count}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Apply Mode */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-muted)]">归档模式</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ applyMode: 'review' })}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      settings.applyMode === 'review'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      审核确认模式（推荐）
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] leading-relaxed">
                      参考 Dewey：先预览新建分类与归属建议，确认后再一键写入
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ applyMode: 'auto' })}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      settings.applyMode === 'auto'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                      <Zap className="w-4 h-4 text-amber-500" />
                      极速直写模式
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] leading-relaxed">
                      自动创建新分类文件夹并实时放入书签，每批完成立即落库
                    </p>
                  </button>
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs cursor-pointer">
                  <span>允许 AI 自动新建分类</span>
                  <input
                    type="checkbox"
                    checked={settings.allowNewFolders}
                    onChange={(e) => onUpdateSettings({ allowNewFolders: e.target.checked })}
                    className="accent-indigo-600 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs cursor-pointer">
                  <span>先用本地规则快分 (0 Token)</span>
                  <input
                    type="checkbox"
                    checked={settings.useRulesFirst}
                    onChange={(e) => onUpdateSettings({ useRulesFirst: e.target.checked })}
                    className="accent-indigo-600 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs cursor-pointer">
                  <span>同时生成一句话摘要</span>
                  <input
                    type="checkbox"
                    checked={settings.generateSummary}
                    onChange={(e) => onUpdateSettings({ generateSummary: e.target.checked })}
                    className="accent-indigo-600 cursor-pointer"
                  />
                </label>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs">
                  <span>分类语言</span>
                  <select
                    value={settings.outputLanguage}
                    onChange={(e) =>
                      onUpdateSettings({ outputLanguage: e.target.value as LLMSettings['outputLanguage'] })
                    }
                    className="bg-transparent font-medium outline-none cursor-pointer"
                  >
                    <option value="zh">中文</option>
                    <option value="mixed">中英混合</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>

              {/* Speed Tuning */}
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Settings2 className="w-3.5 h-3.5" /> 速度与精度调优
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    更换模型 / API
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-muted)]">批大小</span>
                      <span className="font-bold">{settings.batchSize} 条/批</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={30}
                      step={1}
                      value={settings.batchSize}
                      onChange={(e) => onUpdateSettings({ batchSize: Number(e.target.value) })}
                      className="w-full accent-indigo-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-muted)]">并发数</span>
                      <span className="font-bold">{settings.concurrency} 路</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={settings.concurrency}
                      onChange={(e) => onUpdateSettings({ concurrency: Number(e.target.value) })}
                      className="w-full accent-indigo-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-muted)]">最多新建类目</span>
                      <span className="font-bold">{settings.maxNewFolders} 个</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={settings.maxNewFolders}
                      onChange={(e) => onUpdateSettings({ maxNewFolders: Number(e.target.value) })}
                      className="w-full accent-indigo-600 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Live Telemetry View */
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    {progress.state === 'running' && (
                      <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                    )}
                    {progress.state === 'done' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                    {progress.state === 'error' && <AlertTriangle className="w-4 h-4 text-red-500" />}
                    {progress.phase === 'rules' && 'Stage 0 · 执行本地规则快分'}
                    {progress.phase === 'taxonomy' && 'Stage 1 · 抽样聚类构建全局分类体系'}
                    {progress.phase === 'batches' && `Stage 2 · 并发批处理 (${progress.currentBatch}/${progress.totalBatches})`}
                    {progress.phase === 'complete' && '分类任务已完成'}
                  </span>
                  <span className="font-bold text-[var(--accent)]">
                    {progress.processed} / {progress.total} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      progress.state === 'error'
                        ? 'bg-red-500'
                        : progress.state === 'done'
                          ? 'bg-emerald-500'
                          : 'bg-gradient-to-r from-indigo-500 to-sky-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5 text-center">
                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">速度</div>
                  <div className="text-sm font-bold mt-0.5">{progress.itemsPerSec}/s</div>
                </div>
                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">预计剩余</div>
                  <div className="text-sm font-bold mt-0.5">{running ? `${etaSec}s` : '—'}</div>
                </div>
                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">Token 消耗</div>
                  <div className="text-sm font-bold mt-0.5">
                    {progress.estimatedTokens > 1000
                      ? `${(progress.estimatedTokens / 1000).toFixed(1)}k`
                      : progress.estimatedTokens}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] p-2.5">
                  <div className="text-[11px] text-[var(--text-muted)]">新建分类</div>
                  <div className="text-sm font-bold mt-0.5 text-[var(--accent)]">
                    {progress.newFoldersCreated.length}
                  </div>
                </div>
              </div>

              {progress.newFoldersCreated.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    {settings.applyMode === 'review' ? '本次建议新建的分类' : '本次已自动创建的分类'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {progress.newFoldersCreated.map((n) => (
                      <span
                        key={n}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)]"
                      >
                        ✨ {n}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 max-h-48 overflow-y-auto space-y-1 font-mono text-[11px]">
                {progress.recentLogs.map((l, i) => (
                  <div
                    key={`${l.ts}_${i}`}
                    className={
                      l.level === 'error'
                        ? 'text-red-500'
                        : l.level === 'warn'
                          ? 'text-amber-500'
                          : l.level === 'success'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-muted)]'
                    }
                  >
                    {l.text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-default)] flex items-center justify-between gap-2">
          {!progress ? (
            <>
              <span className="text-xs text-[var(--text-muted)]">
                将处理 <strong className="text-[var(--text-primary)]">{scopeItems.length}</strong> 条书签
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
                  disabled={!scopeItems.length}
                  onClick={handleStart}
                  className="h-9 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 hover:opacity-95 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  开始智能分类
                </button>
              </div>
            </>
          ) : running ? (
            <>
              <span className="text-xs text-[var(--text-muted)]">每批完成自动落库，随时可暂停或停止</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={togglePause}
                  className="h-9 px-3.5 rounded-xl border border-[var(--border-default)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {paused ? '继续' : '暂停'}
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  className="h-9 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  停止
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setProgress(null)}
                className="h-9 px-3.5 rounded-xl border border-[var(--border-default)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                重新配置
              </button>
              <div className="flex gap-2">
                {settings.applyMode === 'review' && progress.llmProcessed > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToReview();
                    }}
                    className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    去审核确认建议
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-xl border border-[var(--border-default)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  完成
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
