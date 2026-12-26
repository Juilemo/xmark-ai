import React, { useEffect, useState } from 'react';
import { Bookmark, Sparkles, RefreshCw, PanelRight, Settings, ArrowUpRight, Square } from 'lucide-react';
import { getBookmarkCounts, subscribeDbChanges } from '../lib/db.ts';
import { applyTheme, loadSettings } from '../lib/settings.ts';
import type { LLMSettings } from '../lib/types.ts';

interface LiveSyncStatus {
  state: 'idle' | 'running' | 'rate_limit' | 'done' | 'stopped';
  text: string;
  pages?: number;
  captured?: number;
  updatedAt?: number;
}

const SYNC_STATUS_KEY = 'xmark_ai_live_sync';

export const PopupApp: React.FC = () => {
  const [counts, setCounts] = useState({ total: 0, uncategorized: 0, staged: 0, folders: 0 });
  const [settings, setSettings] = useState<LLMSettings | null>(null);
  const [liveSync, setLiveSync] = useState<LiveSyncStatus | null>(null);
  const [syncTip, setSyncTip] = useState('');

  const refresh = async () => {
    const [c, s] = await Promise.all([getBookmarkCounts(), loadSettings()]);
    setCounts(c);
    setSettings(s);
    applyTheme(s.theme);
    try {
      const stored = await chrome.storage.local.get(SYNC_STATUS_KEY);
      if (stored[SYNC_STATUS_KEY]) setLiveSync(stored[SYNC_STATUS_KEY] as LiveSyncStatus);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refresh();
    const unsub = subscribeDbChanges(refresh);
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[SYNC_STATUS_KEY]?.newValue) {
        setLiveSync(changes[SYNC_STATUS_KEY].newValue as LiveSyncStatus);
      }
    };
    chrome.storage?.onChanged?.addListener(onStorage);
    return () => {
      unsub();
      chrome.storage?.onChanged?.removeListener(onStorage);
    };
  }, []);

  const openDashboard = (hash?: string) => {
    chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD', hash }, () => {
      window.close();
    });
  };

  const openSidePanel = async () => {
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (active?.id != null && chrome.sidePanel?.open) {
        await chrome.sidePanel.open({ tabId: active.id });
        window.close();
        return;
      }
    } catch {
      // fall back to background worker
    }
    chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' }, () => {
      window.close();
    });
  };

  const isLiveSyncing =
    liveSync &&
    (liveSync.state === 'running' || liveSync.state === 'rate_limit') &&
    Date.now() - (liveSync.updatedAt || 0) < 30_000;

  const triggerSync = async () => {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id != null && /^https:\/\/(x|twitter)\.com\/(.*\/)?bookmarks/.test(active.url || '')) {
      if (isLiveSyncing) {
        chrome.tabs.sendMessage(active.id, { type: 'STOP_PAGE_SYNC' }, () => {
          if (chrome.runtime.lastError) {
            setSyncTip('请先按 F5 刷新当前 X 书签页再操作');
          }
        });
        return;
      }
      chrome.tabs.sendMessage(active.id, { type: 'START_PAGE_SYNC', maxItems: 0 }, () => {
        if (chrome.runtime.lastError) {
          setSyncTip('请先按 F5 刷新当前 X 书签页，然后再点击同步全部');
          return;
        }
        setSyncTip('已启动同步全部！可保持本弹窗查看实时进度');
      });
    } else {
      await chrome.tabs.create({ url: 'https://x.com/i/bookmarks' });
      window.close();
    }
  };

  const hasModelReady = Boolean(
    settings && (settings.apiKey.trim() || settings.presetId === 'ollama' || settings.presetId === 'custom'),
  );

  return (
    <div className="w-[368px] p-4 bg-[var(--bg-canvas)] text-[var(--text-primary)] space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-900 via-indigo-600 to-sky-500 flex items-center justify-center text-white shadow-sm">
            <Bookmark className="w-4 h-4" fill="currentColor" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">XMark AI</div>
            <div className="text-[11px] text-[var(--text-muted)]">X 书签极速智能分类</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openDashboard('settings')}
          className="p-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
          title="大模型设置"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-center">
          <div className="text-[10.5px] text-[var(--text-muted)]">已存档</div>
          <div className="text-lg font-bold mt-0.5">{counts.total}</div>
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-center">
          <div className="text-[10.5px] text-[var(--text-muted)]">未分类</div>
          <div className="text-lg font-bold mt-0.5 text-[var(--accent)]">{counts.uncategorized}</div>
        </div>
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-center">
          <div className="text-[10.5px] text-[var(--text-muted)]">分类数</div>
          <div className="text-lg font-bold mt-0.5">{counts.folders}</div>
        </div>
      </div>

      {counts.staged > 0 && (
        <button
          type="button"
          onClick={() => openDashboard('review')}
          className="w-full px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center justify-between cursor-pointer hover:bg-amber-500/20"
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            有 {counts.staged} 条 AI 分类建议待审核
          </span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      )}

      {/* Primary Actions */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => openDashboard('classify')}
          className="w-full h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm"
        >
          <Sparkles className="w-4 h-4" />
          打开书签库 & AI 自动分类
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={triggerSync}
            className={`h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              isLiveSyncing
                ? 'border-red-500/40 bg-red-600 text-white hover:bg-red-700'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {isLiveSyncing ? <Square className="w-3 h-3" /> : <RefreshCw className="w-3.5 h-3.5 text-[var(--accent)]" />}
            {isLiveSyncing ? '停止同步' : '同步全部书签'}
          </button>
          <button
            type="button"
            onClick={openSidePanel}
            className="h-9 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PanelRight className="w-3.5 h-3.5 text-sky-500" />
            侧边栏伴侣
          </button>
        </div>
      </div>

      {(isLiveSyncing || liveSync?.text || syncTip) && (
        <div className="text-[11px] leading-snug px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--text-secondary)]">
          {isLiveSyncing ? liveSync?.text : syncTip || liveSync?.text}
        </div>
      )}

      {/* Footer status */}
      <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5 truncate">
          <span className={`w-2 h-2 rounded-full ${hasModelReady ? 'bg-emerald-500' : 'bg-amber-400'}`} />
          {hasModelReady ? `模型就绪：${settings?.model}` : '未配置 API Key'}
        </span>
        <button
          type="button"
          onClick={() => openDashboard()}
          className="text-[var(--accent)] font-medium hover:underline cursor-pointer shrink-0"
        >
          进入工作台 →
        </button>
      </div>
    </div>
  );
};
