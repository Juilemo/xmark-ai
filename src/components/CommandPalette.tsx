import React, { useState, useEffect, useRef } from 'react';
import { Search, Sparkles, X, Loader2, ExternalLink, ArrowRight } from 'lucide-react';
import type { Bookmark, Folder, LLMSettings } from '../lib/types.ts';
import { searchBookmarksLocal } from '../lib/search.ts';
import { askLibraryAI } from '../lib/classifier.ts';

interface Props {
  open: boolean;
  initialMode?: 'search' | 'ai';
  bookmarks: Bookmark[];
  folders: Folder[];
  settings: LLMSettings;
  onClose: () => void;
  onSelectBookmark: (b: Bookmark) => void;
  onOpenSettings: () => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  initialMode = 'search',
  bookmarks,
  folders,
  settings,
  onClose,
  onSelectBookmark,
  onOpenSettings,
}) => {
  const [mode, setMode] = useState<'search' | 'ai'>(initialMode);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [cited, setCited] = useState<Bookmark[]>([]);
  const [latencyMs, setLatencyMs] = useState(0);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const localHits = mode === 'search' ? searchBookmarksLocal(bookmarks, query, folders).slice(0, 12) : [];

  const handleAsk = async () => {
    if (!query.trim()) return;
    if (!settings.apiKey.trim() && settings.presetId !== 'ollama' && settings.presetId !== 'custom') {
      setError('请先在大模型设置中配置 API Key（或切换为本地 Ollama）');
      return;
    }
    setLoading(true);
    setError('');
    setAiAnswer('');
    setCited([]);
    try {
      const res = await askLibraryAI(query.trim(), bookmarks, folders, settings);
      setAiAnswer(res.answer);
      setCited(res.citedBookmarks);
      setLatencyMs(res.latencyMs);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[680px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mode switcher + Input */}
        <div className="p-3 border-b border-[var(--border-default)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
              <button
                type="button"
                onClick={() => setMode('search')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  mode === 'search'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                瞬时搜索
              </button>
              <button
                type="button"
                onClick={() => setMode('ai')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  mode === 'ai'
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                AI 问答检索
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {mode === 'search' ? (
              <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0 ml-1" />
            ) : (
              <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0 ml-1" />
            )}
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && mode === 'ai') {
                  e.preventDefault();
                  handleAsk();
                }
              }}
              placeholder={
                mode === 'search'
                  ? '搜索全文、作者、域名、标签、笔记...'
                  : '问你的书签库：例如「我收藏过哪些 AI Agent 或提速技巧？」'
              }
              className="flex-1 bg-transparent text-sm outline-none py-1.5 text-[var(--text-primary)]"
            />
            {mode === 'ai' && (
              <button
                type="button"
                disabled={loading || !query.trim()}
                onClick={handleAsk}
                className="h-8 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                提问
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[58vh] overflow-y-auto p-3">
          {mode === 'search' ? (
            localHits.length === 0 ? (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">
                未找到匹配书签，试试切换到「AI 问答检索」做语义提问
              </div>
            ) : (
              <div className="space-y-1">
                {localHits.map((b) => {
                  const f = b.folderId ? folderMap.get(b.folderId) : undefined;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        onSelectBookmark(b);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] transition-colors flex items-start gap-3 cursor-pointer"
                    >
                      <span className="text-base mt-0.5 shrink-0">{f ? f.icon : '📥'}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">{b.authorName}</span>
                          <span className="text-[var(--text-muted)]">@{b.authorHandle}</span>
                          {f && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium" style={{ background: `${f.color}18`, color: f.color }}>
                              {f.name}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">{b.text}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-3 p-1">
              {error && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    去设置
                  </button>
                </div>
              )}

              {!loading && !aiAnswer && !error && (
                <div className="py-6 space-y-3">
                  <div className="text-xs text-[var(--text-muted)] text-center">试试问这些问题：</div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      '我收藏过哪些提升大模型分类速度或准确率的技巧？',
                      '总结关于独立开发和 SaaS 变现的核心观点',
                      '有哪些值得一看的开源项目或工具？',
                    ].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setQuery(s)}
                        className="px-3 py-1.5 rounded-xl text-xs bg-[var(--bg-subtle)] border border-[var(--border-default)] hover:border-[var(--accent)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {loading && (
                <div className="py-10 flex flex-col items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
                  <span>正在检索相关书签并由 {settings.model} 综合回答...</span>
                </div>
              )}

              {aiAnswer && (
                <div className="rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/60 p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--accent-ink)]">
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      AI 回答（{settings.model}）
                    </span>
                    <span className="opacity-75">{latencyMs}ms</span>
                  </div>
                  <div className="text-[13.5px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                    {aiAnswer}
                  </div>
                </div>
              )}

              {cited.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--text-muted)] px-1">引用来源书签</div>
                  {cited.map((b) => (
                    <div
                      key={b.id}
                      onClick={() => {
                        onSelectBookmark(b);
                        onClose();
                      }}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium">
                          {b.authorName} <span className="text-[var(--text-muted)] font-normal">@{b.authorHandle}</span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{b.text}</p>
                      </div>
                      <a
                        href={b.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
