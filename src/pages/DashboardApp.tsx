import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Bookmark as BookmarkIcon,
  Inbox,
  Sparkles,
  BookOpen,
  Star,
  Clock,
  Zap,
  Settings,
  Plus,
  Search,
  LayoutGrid,
  List,
  Download,
  RefreshCw,
  UploadCloud,
  Sun,
  Moon,
  Wand2,
  Trash2,
  Lock,
  CheckCircle2,
  Edit2,
  Loader2,
  X,
  Check,
} from 'lucide-react';
import {
  clearAllData,
  deleteBookmarks,
  deleteFolderAndUnassign,
  deleteRule,
  getAllBookmarks,
  getAllFolders,
  getAllRules,
  mergeFolders,
  putBookmarksDirect,
  putFolder,
  putFolders,
  putRule,
  subscribeDbChanges,
  updateBookmark,
  upsertBookmarks,
} from '../lib/db.ts';
import { DEFAULT_SETTINGS, FOLDER_COLORS, FOLDER_ICONS, makeId, pickColor } from '../lib/constants.ts';
import { applyTheme, loadSettings, saveSettings } from '../lib/settings.ts';
import { findSimilarFolder, suggestFolderConsolidation, type FolderMergeSuggestion } from '../lib/classifier.ts';
import { matchBookmarkAgainstRules } from '../lib/rules.ts';
import { createSampleBookmarks } from '../lib/sample-data.ts';
import { searchBookmarksLocal } from '../lib/search.ts';
import { exportAsJSON } from '../lib/export-import.ts';
import type { Bookmark, ClassificationRule, DashboardView, Folder, LLMSettings } from '../lib/types.ts';
import { BookmarkCard } from '../components/BookmarkCard.tsx';
import { BookmarkDetailDrawer } from '../components/BookmarkDetailDrawer.tsx';
import { ClassifyModal } from '../components/ClassifyModal.tsx';
import { CommandPalette } from '../components/CommandPalette.tsx';
import { DigestView } from '../components/DigestView.tsx';
import { FolderModal } from '../components/FolderModal.tsx';
import { ImportExportModal } from '../components/ImportExportModal.tsx';
import { PushToXModal, PUSH_PLAN_KEY } from '../components/PushToXModal.tsx';
import { ReviewQueueView } from '../components/ReviewQueueView.tsx';
import { RulesView } from '../components/RulesView.tsx';
import { SettingsView } from '../components/SettingsView.tsx';

type SortKey = 'bookmarked' | 'created' | 'popular' | 'confidence';

export const DashboardApp: React.FC = () => {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [rules, setRules] = useState<ClassificationRule[]>([]);
  const [settings, setSettings] = useState<LLMSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  const [view, setView] = useState<DashboardView>('all');
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('bookmarked');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [detailBookmark, setDetailBookmark] = useState<Bookmark | null>(null);

  const [classifyOpen, setClassifyOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<'search' | 'ai'>('search');
  const [ioOpen, setIoOpen] = useState(false);
  const [pushXOpen, setPushXOpen] = useState(false);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);

  // Taxonomy optimizer state
  const [optimizing, setOptimizing] = useState(false);
  const [mergeSuggestions, setMergeSuggestions] = useState<FolderMergeSuggestion[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const refreshAll = useCallback(async () => {
    const [bms, fls, rls] = await Promise.all([
      getAllBookmarks(),
      getAllFolders(),
      getAllRules(),
    ]);
    setBookmarks(bms);
    setFolders(fls);
    setRules(rls);
    setDetailBookmark((prev) => (prev ? bms.find((x) => x.id === prev.id) || null : null));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const s = await loadSettings();
        setSettings(s);
        applyTheme(s.theme);
        await refreshAll();
      } catch (err) {
        console.error('XMark AI init error:', err);
      } finally {
        setLoaded(true);
      }

      const hash = location.hash.replace(/^#/, '');
      if (hash === 'classify') setClassifyOpen(true);
      if (hash === 'review') setView('review');
      if (hash === 'settings') setView('settings');
      if (hash === 'digest') setView('digest');
    })();

    const unsub = subscribeDbChanges(() => {
      refreshAll();
    });
    return unsub;
  }, [refreshAll]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteMode('search');
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleUpdateSettings = async (patch: Partial<LLMSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
    if (patch.theme) applyTheme(patch.theme);
  };

  // Counts
  const counts = useMemo(() => {
    const byFolder = new Map<string, number>();
    const byTag = new Map<string, number>();
    let uncategorized = 0;
    let staged = 0;
    let favorites = 0;
    let recent = 0;
    const cutoff = Date.now() - 7 * 86400_000;

    for (const b of bookmarks) {
      if (b.folderId) byFolder.set(b.folderId, (byFolder.get(b.folderId) || 0) + 1);
      else uncategorized++;
      if (b.aiStatus === 'staged' && b.proposal) staged++;
      if (b.favorite) favorites++;
      if ((b.bookmarkedAt || b.syncedAt) >= cutoff) recent++;
      for (const t of b.tags) byTag.set(t, (byTag.get(t) || 0) + 1);
    }

    const topTags = Array.from(byTag.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 18);

    return { byFolder, uncategorized, staged, favorites, recent, topTags };
  }, [bookmarks]);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const filteredBookmarks = useMemo(() => {
    let list = bookmarks;
    if (activeFolderId) {
      list = list.filter((b) => b.folderId === activeFolderId);
    } else if (view === 'uncategorized') {
      list = list.filter((b) => !b.folderId);
    } else if (view === 'favorites') {
      list = list.filter((b) => b.favorite);
    } else if (view === 'recent') {
      const cutoff = Date.now() - 7 * 86400_000;
      list = list.filter((b) => (b.bookmarkedAt || b.syncedAt) >= cutoff);
    }
    if (activeTag) {
      list = list.filter((b) => b.tags.includes(activeTag));
    }
    if (searchQuery.trim()) {
      list = searchBookmarksLocal(list, searchQuery, folders);
    }

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'created') return b.createdAt - a.createdAt;
      if (sortBy === 'popular') {
        return b.metrics.likes + b.metrics.bookmarks - (a.metrics.likes + a.metrics.bookmarks);
      }
      if (sortBy === 'confidence') {
        return (b.aiConfidence ?? -1) - (a.aiConfidence ?? -1);
      }
      return (b.bookmarkedAt || b.syncedAt) - (a.bookmarkedAt || a.syncedAt);
    });
    return sorted;
  }, [bookmarks, view, activeFolderId, activeTag, searchQuery, sortBy, folders]);

  // Actions
  const handleSyncFromX = async () => {
    try {
      const tabs = await chrome.tabs.query({ url: ['https://x.com/i/bookmarks*', 'https://twitter.com/i/bookmarks*'] });
      if (tabs.length > 0 && tabs[0].id != null) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        if (tabs[0].windowId != null) await chrome.windows.update(tabs[0].windowId, { focused: true });
        chrome.tabs.sendMessage(tabs[0].id, { type: 'START_PAGE_SYNC', maxItems: 0 });
        showToast('已在 X 书签页启动一键自动同步');
      } else {
        await chrome.tabs.create({ url: 'https://x.com/i/bookmarks' });
        showToast('已打开 X 书签页，点击右下角「同步全部」即可抓取');
      }
    } catch {
      window.open('https://x.com/i/bookmarks', '_blank');
    }
  };

  const handleStartPushToX = async (plan: import('../lib/types.ts').PushToXPlan) => {
    try {
      await chrome.storage?.local?.set({ [PUSH_PLAN_KEY]: plan });
      const tabs = await chrome.tabs.query({
        url: ['https://x.com/i/bookmarks*', 'https://twitter.com/i/bookmarks*'],
      });
      if (tabs.length > 0 && tabs[0].id != null) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        if (tabs[0].windowId != null) await chrome.windows.update(tabs[0].windowId, { focused: true });
        chrome.tabs.sendMessage(tabs[0].id, { type: 'START_PUSH_TO_X', plan }, () => {
          if (chrome.runtime.lastError) {
            showToast('计划已保存，请刷新 X 书签页后点浮窗「写入 X 分类」');
          } else {
            showToast('已在 X 书签页启动写入原生分类！');
          }
        });
      } else {
        await chrome.tabs.create({ url: 'https://x.com/i/bookmarks' });
        showToast('已打开 X 书签页，点击浮窗「写入 X 分类」即可开始');
      }
    } catch {
      window.open('https://x.com/i/bookmarks', '_blank');
    }
  };

  const handleResetPushMarks = async () => {
    const updates = bookmarks
      .filter((b) => b.syncedToXFolder)
      .map((b) => ({ ...b, syncedToXFolder: undefined, syncedToXAt: undefined }));
    if (updates.length) await putBookmarksDirect(updates, true);
    await refreshAll();
    showToast(`已重置 ${updates.length} 条同步标记`);
  };

  const handleLoadSamples = async () => {
    const samples = createSampleBookmarks();
    const res = await upsertBookmarks(samples, { preserveUserFields: true });
    await refreshAll();
    showToast(`已加载 ${res.added} 条示例书签（总计 ${res.total} 条）`);
  };

  const handleImport = async (incomingBms: Bookmark[], incomingFolders: Folder[]) => {
    if (incomingFolders.length) await putFolders(incomingFolders, false);
    const res = await upsertBookmarks(incomingBms, { preserveUserFields: true });
    await refreshAll();
    showToast(`导入完成：新增 ${res.added} 条，更新 ${res.updated} 条`);
  };

  const handleBatchCommitted = useCallback(
    async (updatedBookmarks: Bookmark[], createdFolders: Folder[]) => {
      if (createdFolders.length) await putFolders(createdFolders, false);
      if (updatedBookmarks.length) await putBookmarksDirect(updatedBookmarks, true);
      await refreshAll();
    },
    [refreshAll],
  );

  const handleAssignFolder = async (bookmarkId: string, folderId: string | null) => {
    await updateBookmark(bookmarkId, {
      folderId,
      aiStatus: folderId ? 'categorized' : 'none',
      proposal: null,
    });
    await refreshAll();
  };

  const handleSaveFolder = async (data: {
    id?: string;
    name: string;
    icon: string;
    color: string;
    description: string;
  }) => {
    if (data.id) {
      const existing = folders.find((f) => f.id === data.id);
      if (existing) {
        await putFolder({ ...existing, ...data, updatedAt: Date.now() });
        showToast(`已更新分类「${data.name}」`);
      }
    } else {
      const folder: Folder = {
        id: makeId('fld'),
        name: data.name,
        icon: data.icon,
        color: data.color,
        description: data.description,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        createdBy: 'user',
        sortOrder: folders.length,
      };
      await putFolder(folder);
      showToast(`已新建分类「${data.name}」`);
    }
    await refreshAll();
  };

  const handleAcceptReviewBatch = async (
    items: Array<{
      bookmark: Bookmark;
      targetFolderName: string;
      isNew: boolean;
      icon?: string;
      color?: string;
      description?: string;
    }>,
  ) => {
    const workingFolders = [...folders];
    const newFolders: Folder[] = [];
    const updatedBms: Bookmark[] = [];

    for (const item of items) {
      let folder = findSimilarFolder(item.targetFolderName, workingFolders);
      if (!folder) {
        folder = {
          id: makeId('fld'),
          name: item.targetFolderName.trim(),
          icon: item.icon || FOLDER_ICONS[workingFolders.length % FOLDER_ICONS.length],
          color: item.color || pickColor(workingFolders.map((f) => f.color), workingFolders.length),
          description: item.description || '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          createdBy: 'ai',
          sortOrder: workingFolders.length,
        };
        workingFolders.push(folder);
        newFolders.push(folder);
      }

      const p = item.bookmark.proposal;
      updatedBms.push({
        ...item.bookmark,
        folderId: folder.id,
        tags: Array.from(new Set([...(item.bookmark.tags || []), ...(p?.tags || [])])).slice(0, 6),
        summary: p?.summary || item.bookmark.summary,
        aiStatus: 'categorized',
        aiConfidence: p?.confidence,
        aiReason: p?.reason,
        proposal: null,
      });
    }

    if (newFolders.length) await putFolders(newFolders, false);
    if (updatedBms.length) await putBookmarksDirect(updatedBms, true);
    await refreshAll();
    showToast(
      `✓ 已采纳 ${updatedBms.length} 条建议${newFolders.length ? `，并自动创建 ${newFolders.length} 个新分类` : ''}`,
    );
  };

  const handleRejectReviewIds = async (ids: string[]) => {
    const idSet = new Set(ids);
    const updates = bookmarks
      .filter((b) => idSet.has(b.id))
      .map((b) => ({ ...b, aiStatus: 'none' as const, proposal: null }));
    await putBookmarksDirect(updates, true);
    await refreshAll();
    showToast(`已清空 ${updates.length} 条建议`);
  };

  const handleRunRulesNow = async (): Promise<number> => {
    const workingFolders = [...folders];
    const newFolders: Folder[] = [];
    const updated: Bookmark[] = [];
    const hitMap = new Map<string, number>();

    for (const bm of bookmarks) {
      if (bm.folderId || bm.locked) continue;
      const hit = matchBookmarkAgainstRules(bm, rules);
      if (!hit) continue;
      let folder = findSimilarFolder(hit.folderName, workingFolders);
      if (!folder) {
        folder = {
          id: makeId('fld'),
          name: hit.folderName,
          icon: hit.folderIcon || '⚡',
          color: hit.folderColor || pickColor(workingFolders.map((f) => f.color), workingFolders.length),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          createdBy: 'rule',
          sortOrder: workingFolders.length,
        };
        workingFolders.push(folder);
        newFolders.push(folder);
      }
      updated.push({
        ...bm,
        folderId: folder.id,
        tags: Array.from(new Set([...bm.tags, ...hit.tags])),
        aiStatus: 'rule',
        aiConfidence: 1,
        aiReason: `命中规则「${hit.rule.name}」`,
        proposal: null,
      });
      hitMap.set(hit.rule.id, (hitMap.get(hit.rule.id) || 0) + 1);
    }

    if (newFolders.length) await putFolders(newFolders, false);
    if (updated.length) await putBookmarksDirect(updated, true);
    for (const r of rules) {
      const add = hitMap.get(r.id);
      if (add) await putRule({ ...r, hitCount: (r.hitCount || 0) + add });
    }
    await refreshAll();
    return updated.length;
  };

  const handleRuleHit = useCallback(
    async (ruleId: string, count: number) => {
      const r = rules.find((x) => x.id === ruleId);
      if (r) await putRule({ ...r, hitCount: (r.hitCount || 0) + count });
    },
    [rules],
  );

  const handleOptimizeFolders = async () => {
    if (folders.length < 2) {
      showToast('至少需要 2 个分类才能执行优化合并');
      return;
    }
    if (!settings.apiKey.trim() && settings.presetId !== 'ollama' && settings.presetId !== 'custom') {
      setView('settings');
      showToast('请先配置大模型 API Key');
      return;
    }
    setOptimizing(true);
    try {
      const suggestions = await suggestFolderConsolidation(folders, bookmarks, settings);
      setMergeSuggestions(suggestions);
      if (!suggestions.length) {
        showToast('✓ 当前分类体系很清晰，无需合并！');
      }
    } catch (err: any) {
      showToast(`优化分析失败：${err?.message || err}`);
    } finally {
      setOptimizing(false);
    }
  };

  const applyMergeSuggestion = async (s: FolderMergeSuggestion) => {
    const keep = folders.find((f) => f.id === s.keepFolderId);
    if (keep && s.keepName !== keep.name) {
      await putFolder({ ...keep, name: s.keepName, updatedAt: Date.now() }, false);
    }
    await mergeFolders(s.mergeFolderIds, s.keepFolderId);
    setMergeSuggestions((prev) =>
      prev ? prev.filter((x) => x.keepFolderId !== s.keepFolderId) : null,
    );
    await refreshAll();
    showToast(`✓ 已合并至「${s.keepName}」`);
  };

  // Bulk helpers
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const bulkMoveTo = async (folderId: string | null) => {
    const targets = bookmarks
      .filter((b) => selectedIds.has(b.id))
      .map((b) => ({ ...b, folderId, aiStatus: folderId ? ('categorized' as const) : ('none' as const), proposal: null }));
    await putBookmarksDirect(targets, true);
    setSelectedIds(new Set());
    await refreshAll();
    showToast(`已移动 ${targets.length} 条书签`);
  };

  const bulkDelete = async () => {
    if (!window.confirm(`确认删除选中的 ${selectedIds.size} 条本地书签吗？`)) return;
    await deleteBookmarks(Array.from(selectedIds));
    setSelectedIds(new Set());
    await refreshAll();
  };

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  const navItems: Array<{ id: DashboardView; label: string; icon: React.ReactNode; badge?: number; badgeColor?: string }> = [
    { id: 'all', label: '全部书签', icon: <BookmarkIcon className="w-4 h-4" />, badge: bookmarks.length },
    { id: 'uncategorized', label: '未分类队列', icon: <Inbox className="w-4 h-4" />, badge: counts.uncategorized },
    {
      id: 'review',
      label: '待审核 AI 建议',
      icon: <Sparkles className="w-4 h-4" />,
      badge: counts.staged,
      badgeColor: counts.staged > 0 ? 'bg-amber-500 text-white' : undefined,
    },
    { id: 'digest', label: '智能摘要 Digest', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'favorites', label: '加星收藏', icon: <Star className="w-4 h-4" />, badge: counts.favorites },
    { id: 'recent', label: '近 7 天同步', icon: <Clock className="w-4 h-4" />, badge: counts.recent },
  ];

  const showingBookmarksGrid = !['review', 'digest', 'rules', 'settings'].includes(view) || Boolean(activeFolderId);

  const currentHeading = activeFolderId
    ? `${folderMap.get(activeFolderId)?.icon || '📁'} ${folderMap.get(activeFolderId)?.name || '分类'}`
    : navItems.find((n) => n.id === view)?.label ||
      (view === 'rules' ? '极速规则配方' : view === 'settings' ? '大模型设置' : '全部书签');

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-muted)] text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> 正在加载 XMark AI 书签库...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Sidebar */}
      <aside className="w-[248px] shrink-0 border-r border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col sticky top-0 h-screen">
        {/* Brand */}
        <div className="px-4 py-4 flex items-center justify-between border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-slate-900 via-indigo-600 to-sky-500 flex items-center justify-center text-white shadow-sm">
              <BookmarkIcon className="w-4 h-4" fill="currentColor" />
            </div>
            <div>
              <div className="text-sm font-bold leading-tight tracking-tight">XMark AI</div>
              <div className="text-[10.5px] text-[var(--text-muted)]">X 书签智能分类库</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
            title="切换深浅色主题"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Sync button */}
        <div className="px-3 pt-3 pb-2 space-y-1.5">
          <button
            type="button"
            onClick={handleSyncFromX}
            className="w-full h-9 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)]" />
            从 X 同步书签
          </button>
          <button
            type="button"
            onClick={() => setPushXOpen(true)}
            className="w-full h-8 rounded-xl border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/18 text-sky-600 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            同步分类到 X
          </button>
        </div>

        {/* Scrollable Nav */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const active = view === item.id && !activeFolderId && !activeTag;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    setActiveFolderId(null);
                    setActiveTag(null);
                    setSelectedIds(new Set());
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.icon}
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        item.badgeColor || 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Folders */}
          <div className="space-y-1">
            <div className="px-2.5 flex items-center justify-between text-[11px] font-semibold text-[var(--text-muted)]">
              <span>分类文件夹 ({folders.length})</span>
              <div className="flex items-center gap-0.5">
                {folders.length >= 2 && (
                  <button
                    type="button"
                    disabled={optimizing}
                    onClick={handleOptimizeFolders}
                    className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--accent)] cursor-pointer"
                    title="AI 一键优化合并重复分类"
                  >
                    {optimizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingFolder(null);
                    setFolderModalOpen(true);
                  }}
                  className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
                  title="新建分类文件夹"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {folders.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
                还没有分类。运行「AI 自动分类」后会自动创建！
              </div>
            ) : (
              <div className="space-y-0.5">
                {folders.map((f) => {
                  const active = activeFolderId === f.id;
                  const count = counts.byFolder.get(f.id) || 0;
                  return (
                    <div key={f.id} className="group flex items-center">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFolderId(f.id);
                          setActiveTag(null);
                          setView('all');
                          setSelectedIds(new Set());
                        }}
                        className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[12.5px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: f.color }}
                        />
                        <span className="shrink-0">{f.icon}</span>
                        <span className="flex-1 text-left truncate">{f.name}</span>
                        <span className="text-[11px] text-[var(--text-muted)] group-hover:hidden">
                          {count}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFolder(f);
                          setFolderModalOpen(true);
                        }}
                        className="hidden group-hover:flex p-1.5 mr-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer shrink-0"
                        title="编辑分类"
                      >
                        <Edit2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tags */}
          {counts.topTags.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-2.5 text-[11px] font-semibold text-[var(--text-muted)]">高频标签</div>
              <div className="flex flex-wrap gap-1 px-2">
                {counts.topTags.map(([tag, cnt]) => {
                  const active = activeTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setActiveTag(active ? null : tag);
                        setView('all');
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      #{tag} <span className="opacity-65">{cnt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom links */}
        <div className="p-3 border-t border-[var(--border-default)] space-y-0.5">
          <button
            type="button"
            onClick={() => setIoOpen(true)}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            导入 / 导出
          </button>
          <button
            type="button"
            onClick={() => {
              setView('rules');
              setActiveFolderId(null);
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[12.5px] font-medium cursor-pointer ${
              view === 'rules' && !activeFolderId
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Zap className="w-4 h-4" />
            极速规则 ({rules.filter((r) => r.enabled).length})
          </button>
          <button
            type="button"
            onClick={() => {
              setView('settings');
              setActiveFolderId(null);
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[12.5px] font-medium cursor-pointer ${
              view === 'settings' && !activeFolderId
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span className="flex-1 text-left truncate">大模型设置</span>
            <span
              className={`w-2 h-2 rounded-full ${
                settings.apiKey.trim() || settings.presetId === 'ollama'
                  ? 'bg-emerald-500'
                  : 'bg-amber-400'
              }`}
              title={settings.apiKey.trim() ? `已配置 ${settings.model}` : '待配置 API Key'}
            />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-20 px-6 py-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)]/85 backdrop-blur-md flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base font-bold truncate">{currentHeading}</h1>
            {activeTag && (
              <button
                type="button"
                onClick={() => setActiveTag(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-[var(--accent-soft)] text-[var(--accent-ink)] cursor-pointer"
              >
                #{activeTag} <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-1 justify-end max-w-[740px]">
            {/* Instant search + Cmd+K trigger */}
            <div className="relative flex-1 max-w-[300px]">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="筛选当前视图..."
                className="w-full h-9 pl-8 pr-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setPaletteMode('ai');
                setPaletteOpen(true);
              }}
              className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              title="Tweetsmash 风格 AI 问答检索 (⌘K)"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="hidden md:inline">AI 问书签</span>
              <kbd className="hidden lg:inline px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-default)] text-[10px] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>

            {showingBookmarksGrid && (
              <>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="h-9 px-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none cursor-pointer"
                >
                  <option value="bookmarked">按收藏时间</option>
                  <option value="created">按发布时间</option>
                  <option value="popular">按互动热度</option>
                  <option value="confidence">按 AI 置信度</option>
                </select>
                <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                  <button
                    type="button"
                    onClick={() => setLayout('grid')}
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      layout === 'grid' ? 'bg-[var(--bg-surface)] shadow-sm text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('list')}
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      layout === 'list' ? 'bg-[var(--bg-surface)] shadow-sm text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => setClassifyOpen(true)}
              className={`h-9 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm shrink-0 ${
                counts.uncategorized > 0 ? 'animate-pulse-glow' : ''
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI 自动分类
              {counts.uncategorized > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white/25 text-[10px] font-bold">
                  {counts.uncategorized}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 p-6">
          {/* Bulk action bar */}
          {selectedIds.size > 0 && showingBookmarksGrid && (
            <div className="mb-4 px-4 py-2.5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] flex items-center justify-between gap-3 flex-wrap animate-fade-in-up">
              <div className="flex items-center gap-3 text-xs font-semibold text-[var(--accent-ink)]">
                <span>已选中 {selectedIds.size} 条书签</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(filteredBookmarks.map((b) => b.id)))}
                  className="underline cursor-pointer"
                >
                  全选当前 ({filteredBookmarks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="underline opacity-75 cursor-pointer"
                >
                  取消选择
                </button>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value === '__none__') bulkMoveTo(null);
                    else if (e.target.value) bulkMoveTo(e.target.value);
                    e.target.value = '';
                  }}
                  className="h-8 px-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs cursor-pointer"
                >
                  <option value="" disabled>批量移动到...</option>
                  <option value="__none__">📥 未分类</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>{f.icon} {f.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setClassifyOpen(true)}
                  className="h-8 px-3 rounded-lg bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> AI 重分类
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const list = bookmarks.filter((b) => selectedIds.has(b.id)).map((b) => ({ ...b, locked: true }));
                    await putBookmarksDirect(list, true);
                    setSelectedIds(new Set());
                    await refreshAll();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" /> 锁定
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const list = bookmarks.filter((b) => selectedIds.has(b.id)).map((b) => ({ ...b, read: true }));
                    await putBookmarksDirect(list, true);
                    setSelectedIds(new Set());
                    await refreshAll();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> 已读
                </button>
                <button
                  type="button"
                  onClick={() => exportAsJSON(bookmarks.filter((b) => selectedIds.has(b.id)), folders)}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-default)] text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> 导出
                </button>
                <button
                  type="button"
                  onClick={bulkDelete}
                  className="h-8 px-2.5 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> 删除
                </button>
              </div>
            </div>
          )}

          {/* Routed views */}
          {!activeFolderId && view === 'review' ? (
            <ReviewQueueView
              bookmarks={bookmarks}
              folders={folders}
              minConfidenceDefault={settings.minAutoAcceptConfidence}
              onAcceptBatch={handleAcceptReviewBatch}
              onRejectIds={handleRejectReviewIds}
              onOpenDetail={setDetailBookmark}
              onStartClassify={() => setClassifyOpen(true)}
            />
          ) : !activeFolderId && view === 'digest' ? (
            <DigestView
              bookmarks={bookmarks}
              folders={folders}
              onOpenDetail={setDetailBookmark}
              onToggleRead={async (b) => {
                await updateBookmark(b.id, { read: !b.read });
                await refreshAll();
              }}
            />
          ) : !activeFolderId && view === 'rules' ? (
            <RulesView
              rules={rules}
              folders={folders}
              onSaveRule={async (rule) => {
                await putRule(rule);
                await refreshAll();
              }}
              onDeleteRule={async (id) => {
                await deleteRule(id);
                await refreshAll();
              }}
              onRunRulesNow={handleRunRulesNow}
            />
          ) : !activeFolderId && view === 'settings' ? (
            <SettingsView
              settings={settings}
              bookmarkCount={bookmarks.length}
              folderCount={folders.length}
              onUpdate={handleUpdateSettings}
              onClearAll={async () => {
                await clearAllData();
                await refreshAll();
                showToast('已清空全部本地数据');
              }}
            />
          ) : bookmarks.length === 0 ? (
            /* Empty onboarding state */
            <div className="max-w-[680px] mx-auto my-12 rounded-3xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-10 text-center space-y-5 shadow-sm">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-500 flex items-center justify-center text-white shadow-lg">
                <Sparkles className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight">欢迎使用 XMark AI 书签智能分类库</h2>
                <p className="text-sm text-[var(--text-muted)] mt-2 leading-relaxed">
                  融合 <strong>Dewey</strong> 的清晰分类审核与 <strong>Tweetsmash</strong> 的 AI 问答检索：<br />
                  微批次并发大模型识别 · 自动新建分类并归档 · 永久本地存档防删帖。
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
                <button
                  type="button"
                  onClick={handleSyncFromX}
                  className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <RefreshCw className="w-4 h-4" />
                  前往 X 一键同步书签
                </button>
                <button
                  type="button"
                  onClick={handleLoadSamples}
                  className="h-10 px-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                  加载 24 条示例书签体验
                </button>
              </div>
              <div className="grid grid-cols-3 gap-3 pt-4 text-left text-xs text-[var(--text-muted)]">
                <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                  <div className="font-bold text-[var(--text-primary)] mb-1">⚡ 极速高准</div>
                  微批次并发 + 抽样聚类锁死类目，防止产生重复碎片分类
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                  <div className="font-bold text-[var(--text-primary)] mb-1">🛡️ 无需 X Premium</div>
                  本地无限自定义文件夹，数据保存在 IndexedDB 永久防删帖
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-subtle)]">
                  <div className="font-bold text-[var(--text-primary)] mb-1">🔍 ⌘K AI 问答</div>
                  支持全文瞬时检索与基于书签库的自然语言引用问答
                </div>
              </div>
            </div>
          ) : filteredBookmarks.length === 0 ? (
            <div className="py-20 text-center text-sm text-[var(--text-muted)]">
              当前筛选条件下没有书签。
            </div>
          ) : (
            <div
              className={
                layout === 'grid'
                  ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start'
                  : 'space-y-2.5 max-w-[1000px]'
              }
            >
              {filteredBookmarks.map((bm) => (
                <BookmarkCard
                  key={bm.id}
                  bookmark={bm}
                  folder={bm.folderId ? folderMap.get(bm.folderId) : undefined}
                  folders={folders}
                  layout={layout}
                  selected={selectedIds.has(bm.id)}
                  onToggleSelect={toggleSelect}
                  onOpenDetail={setDetailBookmark}
                  onAssignFolder={handleAssignFolder}
                  onToggleFavorite={async (b) => {
                    await updateBookmark(b.id, { favorite: !b.favorite });
                    await refreshAll();
                  }}
                  onToggleRead={async (b) => {
                    await updateBookmark(b.id, { read: !b.read });
                    await refreshAll();
                  }}
                  onTagClick={(tag) => setActiveTag(tag)}
                  onCreateFolderFromCard={() => {
                    setEditingFolder(null);
                    setFolderModalOpen(true);
                  }}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <BookmarkDetailDrawer
        bookmark={detailBookmark}
        folders={folders}
        onClose={() => setDetailBookmark(null)}
        onUpdate={async (id, patch) => {
          await updateBookmark(id, patch);
          await refreshAll();
        }}
        onDelete={async (id) => {
          await deleteBookmarks([id]);
          await refreshAll();
        }}
      />

      <ClassifyModal
        open={classifyOpen}
        bookmarks={bookmarks}
        filteredBookmarks={filteredBookmarks}
        selectedIds={selectedIds}
        folders={folders}
        rules={rules}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onBatchCommitted={handleBatchCommitted}
        onRuleHit={handleRuleHit}
        onClose={() => setClassifyOpen(false)}
        onOpenSettings={() => {
          setActiveFolderId(null);
          setView('settings');
        }}
        onGoToReview={() => {
          setActiveFolderId(null);
          setView('review');
        }}
      />

      <CommandPalette
        open={paletteOpen}
        initialMode={paletteMode}
        bookmarks={bookmarks}
        folders={folders}
        settings={settings}
        onClose={() => setPaletteOpen(false)}
        onSelectBookmark={(b) => setDetailBookmark(b)}
        onOpenSettings={() => {
          setActiveFolderId(null);
          setView('settings');
        }}
      />

      <ImportExportModal
        open={ioOpen}
        bookmarks={bookmarks}
        folders={folders}
        onClose={() => setIoOpen(false)}
        onImport={handleImport}
        onLoadSamples={handleLoadSamples}
      />

      <PushToXModal
        open={pushXOpen}
        bookmarks={bookmarks}
        folders={folders}
        onClose={() => setPushXOpen(false)}
        onStartPush={handleStartPushToX}
        onResetPushMarks={handleResetPushMarks}
      />

      <FolderModal
        open={folderModalOpen}
        editing={editingFolder}
        onClose={() => setFolderModalOpen(false)}
        onSave={handleSaveFolder}
        onDelete={async (folderId) => {
          await deleteFolderAndUnassign(folderId);
          if (activeFolderId === folderId) setActiveFolderId(null);
          await refreshAll();
          showToast('已删除分类，原书签已移回未分类');
        }}
      />

      {/* AI Folder Consolidation Modal */}
      {mergeSuggestions && mergeSuggestions.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
          onClick={() => setMergeSuggestions(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[500px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl p-5 space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-[var(--accent)]" /> AI 建议合并重叠分类
              </h3>
              <button
                type="button"
                onClick={() => setMergeSuggestions(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 max-h-[55vh] overflow-y-auto">
              {mergeSuggestions.map((s) => (
                <div
                  key={s.keepFolderId}
                  className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-2"
                >
                  <div className="text-xs font-semibold">
                    将「{s.mergeNames.join('、')}」合并至「{s.keepName}」
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{s.reason}</div>
                  <button
                    type="button"
                    onClick={() => applyMergeSuggestion(s)}
                    className="h-7 px-3 rounded-lg bg-[var(--accent)] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3" /> 确认合并
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-xl border border-white/10 animate-fade-in-up">
          {toast}
        </div>
      )}
    </div>
  );
};
