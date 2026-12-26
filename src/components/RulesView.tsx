import React, { useState } from 'react';
import { Plus, Trash2, Zap, Play } from 'lucide-react';
import { makeId, pickColor } from '../lib/constants.ts';
import { STARTER_RULES } from '../lib/rules.ts';
import type { ClassificationRule, Folder, RuleField, RuleOperator } from '../lib/types.ts';

interface Props {
  rules: ClassificationRule[];
  folders: Folder[];
  onSaveRule: (rule: ClassificationRule) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onRunRulesNow: () => Promise<number>;
}

const FIELD_LABELS: Record<RuleField, string> = {
  any: '任意字段',
  text: '正文内容',
  author: '作者句柄',
  domain: '链接域名',
  hashtag: '话题标签',
  nativeFolder: 'X 原生目录',
};

const OP_LABELS: Record<RuleOperator, string> = {
  contains: '包含（支持 | 或）',
  equals: '精确等于',
  regex: '正则匹配',
};

export const RulesView: React.FC<Props> = ({
  rules,
  folders,
  onSaveRule,
  onDeleteRule,
  onRunRulesNow,
}) => {
  const [name, setName] = useState('');
  const [field, setField] = useState<RuleField>('domain');
  const [operator, setOperator] = useState<RuleOperator>('contains');
  const [pattern, setPattern] = useState('');
  const [folderName, setFolderName] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [runMsg, setRunMsg] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim() || !folderName.trim()) return;
    await onSaveRule({
      id: makeId('rule'),
      name: name.trim() || `${FIELD_LABELS[field]}: ${pattern.trim()}`,
      enabled: true,
      field,
      operator,
      pattern: pattern.trim(),
      folderName: folderName.trim(),
      folderColor: pickColor(folders.map((f) => f.color), rules.length),
      folderIcon: '⚡',
      tags: tagsText
        .split(/[,，\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean),
      createdAt: Date.now(),
    });
    setName('');
    setPattern('');
    setFolderName('');
    setTagsText('');
  };

  const addStarter = async (idx: number) => {
    const s = STARTER_RULES[idx];
    await onSaveRule({
      ...s,
      enabled: true,
      id: makeId('rule'),
      createdAt: Date.now(),
    });
  };

  return (
    <div className="space-y-5 max-w-[920px]">
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            极速规则配方（0 Token 前置快分）
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            参考 Tweetsmash Recipes：在调用大模型之前，按作者 / 域名 / 关键词毫秒级自动归档，大幅提速并节省 Token。
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            const count = await onRunRulesNow();
            setRunMsg(count > 0 ? `✓ 规则已立即分类 ${count} 条未分类书签` : '没有未分类书签命中当前启用规则');
            setTimeout(() => setRunMsg(''), 3500);
          }}
          className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          立即执行规则
        </button>
      </div>

      {runMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {runMsg}
        </div>
      )}

      {/* Create form */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
      >
        <div className="text-xs font-bold text-[var(--text-secondary)]">新建分类规则</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="规则备注名（可选）"
            className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
          />
          <select
            value={field}
            onChange={(e) => setField(e.target.value as RuleField)}
            className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none"
          >
            {Object.entries(FIELD_LABELS).map(([k, v]) => (
              <option key={k} value={k}>匹配：{v}</option>
            ))}
          </select>
          <select
            value={operator}
            onChange={(e) => setOperator(e.target.value as RuleOperator)}
            className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none"
          >
            {Object.entries(OP_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="匹配词，如 github.com|arxiv.org"
            required
            className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
          />
          <input
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="目标分类名（不存在自动创建）"
            list="xmark-folder-suggestions"
            required
            className="h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
          />
          <datalist id="xmark-folder-suggestions">
            {folders.map((f) => (
              <option key={f.id} value={f.name} />
            ))}
          </datalist>
          <div className="flex gap-2">
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="附加标签（逗号分隔）"
              className="flex-1 h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="h-9 px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> 添加
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap pt-1 text-[11px] text-[var(--text-muted)]">
          <span>快捷模板：</span>
          {STARTER_RULES.map((s, idx) => (
            <button
              key={s.name}
              type="button"
              onClick={() => addStarter(idx)}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-default)] hover:border-[var(--accent)] text-[var(--text-secondary)] cursor-pointer"
            >
              + {s.folderIcon} {s.name}
            </button>
          ))}
        </div>
      </form>

      {/* Rule list */}
      <div className="space-y-2">
        {rules.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)] rounded-2xl border border-dashed border-[var(--border-default)]">
            暂无规则。添加一条常用域名或作者规则即可零 Token 自动归档！
          </div>
        ) : (
          rules.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={() => onSaveRule({ ...r, enabled: !r.enabled })}
                  className="accent-indigo-600 cursor-pointer"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold flex items-center gap-2">
                    <span>{r.name}</span>
                    {r.hitCount ? (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 text-[10px]">
                        累计命中 {r.hitCount}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                    当 <code className="px-1 rounded bg-[var(--bg-subtle)]">{FIELD_LABELS[r.field]}</code>{' '}
                    {OP_LABELS[r.operator]}{' '}
                    <code className="px-1 rounded bg-[var(--bg-subtle)] text-[var(--text-primary)]">{r.pattern}</code>{' '}
                    → 归入 <strong>{r.folderName}</strong>
                    {r.tags.length > 0 && ` · #${r.tags.join(' #')}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDeleteRule(r.id)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
