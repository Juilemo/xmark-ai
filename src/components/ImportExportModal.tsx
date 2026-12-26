import React, { useRef, useState } from 'react';
import { X, Download, Upload, FileJson, FileSpreadsheet, FileText, Sparkles, Copy, Check } from 'lucide-react';
import type { Bookmark, Folder } from '../lib/types.ts';
import { buildMarkdown, exportAsCSV, exportAsJSON, exportAsMarkdown, parseImportFile } from '../lib/export-import.ts';

interface Props {
  open: boolean;
  bookmarks: Bookmark[];
  folders: Folder[];
  onClose: () => void;
  onImport: (bookmarks: Bookmark[], folders: Folder[]) => Promise<void>;
  onLoadSamples: () => Promise<void>;
}

export const ImportExportModal: React.FC<Props> = ({
  open,
  bookmarks,
  folders,
  onClose,
  onImport,
  onLoadSamples,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseImportFile(file.name, text);
      if (!parsed.bookmarks.length) {
        setStatus('未识别到有效书签数据，请检查 JSON / CSV 字段格式。');
        return;
      }
      await onImport(parsed.bookmarks, parsed.folders);
      setStatus(`✓ 成功导入 ${parsed.bookmarks.length} 条书签${parsed.folders.length ? ` 及 ${parsed.folders.length} 个分类` : ''}`);
    } catch (err: any) {
      setStatus(`导入失败：${err?.message || String(err)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden animate-fade-in-up"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
          <h3 className="text-sm font-semibold">导入 / 导出书签知识库</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Import */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" /> 导入数据（兼容 XMark / Dewey / 通用导出 JSON / CSV）
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:border-[var(--accent)] text-center space-y-1 cursor-pointer transition-colors"
              >
                <Upload className="w-5 h-5 mx-auto text-[var(--accent)]" />
                <div className="text-xs font-semibold">选择 JSON / CSV 文件</div>
                <div className="text-[11px] text-[var(--text-muted)]">自动去重合并，不覆盖已有笔记</div>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onLoadSamples();
                  setStatus('✓ 已导入 24 条精选示例书签，现在可以体验 AI 一键自动分类！');
                }}
                className="p-4 rounded-xl border border-[var(--border-default)] bg-[var(--accent-soft)]/70 hover:bg-[var(--accent-soft)] text-center space-y-1 cursor-pointer transition-colors"
              >
                <Sparkles className="w-5 h-5 mx-auto text-[var(--accent)]" />
                <div className="text-xs font-semibold text-[var(--accent-ink)]">加载 24 条示例书签</div>
                <div className="text-[11px] text-[var(--accent-ink)]/80">中英混合 · 立即可试 AI 分类</div>
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            {status && (
              <div className="text-xs px-3 py-2 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                {status}
              </div>
            )}
          </div>

          {/* Export */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-default)]">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> 导出备份（当前共 {bookmarks.length} 条书签 · {folders.length} 个分类）
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => exportAsJSON(bookmarks, folders)}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] text-left cursor-pointer"
              >
                <FileJson className="w-5 h-5 text-indigo-500 shrink-0" />
                <div>
                  <div className="text-xs font-semibold">JSON 完整备份</div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">含分类、标签、笔记与元数据</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => exportAsCSV(bookmarks, folders)}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] text-left cursor-pointer"
              >
                <FileSpreadsheet className="w-5 h-5 text-emerald-500 shrink-0" />
                <div>
                  <div className="text-xs font-semibold">CSV (Excel / Notion)</div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">UTF-8 BOM 无中文乱码</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => exportAsMarkdown(bookmarks, folders)}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] text-left cursor-pointer"
              >
                <FileText className="w-5 h-5 text-sky-500 shrink-0" />
                <div>
                  <div className="text-xs font-semibold">Markdown (Obsidian)</div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">按分类文件夹结构排版</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(buildMarkdown(bookmarks, folders)).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  });
                }}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border-default)] hover:bg-[var(--bg-hover)] text-left cursor-pointer"
              >
                {copied ? <Check className="w-5 h-5 text-emerald-500 shrink-0" /> : <Copy className="w-5 h-5 text-amber-500 shrink-0" />}
                <div>
                  <div className="text-xs font-semibold">{copied ? '已复制到剪贴板' : '复制 Markdown'}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">直接粘贴至 Notion / 笔记</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
