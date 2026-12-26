import React, { useState, useEffect } from 'react';
import { X, Trash2 } from 'lucide-react';
import { FOLDER_COLORS, FOLDER_ICONS } from '../lib/constants.ts';
import type { Folder } from '../lib/types.ts';

interface Props {
  open: boolean;
  editing?: Folder | null;
  onClose: () => void;
  onSave: (data: { id?: string; name: string; icon: string; color: string; description: string }) => void;
  onDelete?: (folderId: string) => void;
}

export const FolderModal: React.FC<Props> = ({ open, editing, onClose, onSave, onDelete }) => {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState(FOLDER_ICONS[0]);
  const [color, setColor] = useState(FOLDER_COLORS[0]);
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open) {
      setName(editing?.name || '');
      setIcon(editing?.icon || FOLDER_ICONS[0]);
      setColor(editing?.color || FOLDER_COLORS[0]);
      setDescription(editing?.description || '');
    }
  }, [open, editing]);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: editing?.id,
      name: name.trim(),
      icon,
      color,
      description: description.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden animate-fade-in-up"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <h3 className="text-sm font-semibold">{editing ? '编辑分类文件夹' : '新建分类文件夹'}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)]">分类名称</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：AI Agent、独立开发、UI 设计..."
              className="w-full h-10 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)]">图标</label>
            <div className="grid grid-cols-8 gap-1.5">
              {FOLDER_ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setIcon(ic)}
                  className={`h-9 rounded-lg text-base flex items-center justify-center border cursor-pointer transition-colors ${
                    icon === ic
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {ic}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)]">颜色标签</label>
            <div className="flex flex-wrap gap-2">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                    color === c ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110' : 'hover:scale-105'
                  }`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-muted)]">
              分类范围说明（可选，有助于 AI 更准确归类）
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例如：Prompt 技巧、Agent 架构、LLM 评测与工程实践"
              className="w-full h-9 px-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-default)] flex items-center justify-between">
          {editing && onDelete ? (
            <button
              type="button"
              onClick={() => {
                onDelete(editing.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除分类
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-[var(--border-default)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {editing ? '保存修改' : '创建分类'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
