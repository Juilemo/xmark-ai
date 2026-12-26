import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  XCircle,
  Zap,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { PROVIDER_PRESETS } from '../lib/constants.ts';
import { testLLMConnection } from '../lib/llm-client.ts';
import type { LLMSettings } from '../lib/types.ts';

interface Props {
  settings: LLMSettings;
  bookmarkCount: number;
  folderCount: number;
  onUpdate: (patch: Partial<LLMSettings>) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const SettingsView: React.FC<Props> = ({
  settings,
  bookmarkCount,
  folderCount,
  onUpdate,
  onClearAll,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const activePreset =
    PROVIDER_PRESETS.find((p) => p.id === settings.presetId) || PROVIDER_PRESETS[0];

  const selectPreset = async (id: string) => {
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setTestResult(null);
    await onUpdate({
      presetId: p.id,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      model: p.defaultModel,
    });
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testLLMConnection(settings);
      setTestResult({ ok: res.ok, message: res.message });
    } finally {
      setTesting(false);
    }
  };

  const flashSaved = () => {
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1500);
  };

  return (
    <div className="space-y-5 max-w-[920px] pb-10">
      {/* Provider Presets */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-base font-bold">大模型服务配置（BYOK · 仅存本地）</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              API Key 仅保存在本机 <code>chrome.storage.local</code>，直连你选择的模型接口，无任何第三方中转。
            </p>
          </div>
          {savedToast && (
            <span className="text-xs font-medium text-emerald-600">✓ 已自动保存</span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {PROVIDER_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p.id)}
              className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                settings.presetId === p.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-xs font-bold truncate">{p.name}</div>
              <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                {p.speedHint}
              </div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)] flex items-center justify-between">
              <span>API Key</span>
              {activePreset.docsUrl && (
                <a
                  href={activePreset.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-[var(--accent)] inline-flex items-center gap-0.5 hover:underline"
                >
                  获取 Key <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={settings.apiKey}
                onChange={(e) => {
                  onUpdate({ apiKey: e.target.value });
                  flashSaved();
                }}
                placeholder={activePreset.keyPlaceholder}
                className="w-full h-10 pl-3 pr-9 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)] font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)]">模型名称</label>
            <input
              value={settings.model}
              onChange={(e) => {
                onUpdate({ model: e.target.value });
                flashSaved();
              }}
              placeholder="例如 deepseek-chat / gemini-2.5-flash"
              className="w-full h-10 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)] font-mono"
            />
            {activePreset.suggestedModels.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {activePreset.suggestedModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onUpdate({ model: m });
                      flashSaved();
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border cursor-pointer ${
                      settings.model === m
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                        : 'border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-muted)]">API Base URL</label>
          <input
            value={settings.baseUrl}
            onChange={(e) => {
              onUpdate({ baseUrl: e.target.value });
              flashSaved();
            }}
            placeholder="https://api.deepseek.com/v1"
            className="w-full h-10 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)] font-mono"
          />
        </div>

        <div className="flex items-center gap-3 flex-wrap pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            测试连接 & 测速
          </button>
          {testResult && (
            <div
              className={`text-xs inline-flex items-center gap-1.5 ${
                testResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
              }`}
            >
              {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
              <span className="break-all">{testResult.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* Classification preferences */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
        <h3 className="text-sm font-bold">分类偏好与个性化指令</h3>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-muted)]">
            自定义分类提示（告诉 AI 你关注哪些领域，识别更贴合你的思维习惯）
          </label>
          <textarea
            value={settings.customInstructions}
            onChange={(e) => onUpdate({ customInstructions: e.target.value })}
            rows={3}
            placeholder="例如：我是全栈开发与 AI 产品经理，请优先区分 AI Agent、Prompt 工程、前端框架、独立开发与 SaaS 增长、UI/UX 设计、投资理财；不要创建太碎的小分类。"
            className="w-full p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs leading-relaxed outline-none focus:border-[var(--accent)] resize-y"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">默认批大小</span>
              <span className="font-bold">{settings.batchSize} 条/批</span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              value={settings.batchSize}
              onChange={(e) => onUpdate({ batchSize: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">默认并发数</span>
              <span className="font-bold">{settings.concurrency} 路</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              value={settings.concurrency}
              onChange={(e) => onUpdate({ concurrency: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">总分类软上限</span>
              <span className="font-bold">{settings.maxTotalFolders} 个</span>
            </div>
            <input
              type="range"
              min={6}
              max={40}
              value={settings.maxTotalFolders}
              onChange={(e) => onUpdate({ maxTotalFolders: Number(e.target.value) })}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-default)] text-xs">
          <span className="text-[var(--text-muted)]">界面外观</span>
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            {([
              { id: 'system', label: '跟随系统' },
              { id: 'light', label: '浅色' },
              { id: 'dark', label: '深色' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdate({ theme: t.id })}
                className={`px-3 py-1 rounded-lg font-medium cursor-pointer ${
                  settings.theme === t.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Storage & Danger zone */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="text-sm font-bold">本地存储统计</h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            当前 IndexedDB 永久存档：{bookmarkCount} 条书签 · {folderCount} 个分类（无云端上传，删帖不丢）
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('确认清空全部本地书签、分类与规则吗？此操作不可撤销（建议先导出 JSON 备份）。')) {
              onClearAll();
            }
          }}
          className="h-9 px-3.5 rounded-xl border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          清空全部本地数据
        </button>
      </div>
    </div>
  );
};
