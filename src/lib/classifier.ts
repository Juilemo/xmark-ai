import { FOLDER_COLORS, FOLDER_ICONS, makeId, normalizeFolderName, pickColor } from './constants.ts';
import { callLLM, estimateTokens, extractJsonObject } from './llm-client.ts';
import { matchBookmarkAgainstRules } from './rules.ts';
import type {
  AIProposal,
  Bookmark,
  ClassificationProgress,
  ClassificationRule,
  Folder,
  LLMSettings,
} from './types.ts';

/**
 * Compact, high-signal representation (~90-140 tokens/item) so fast small models
 * classify 12-25 bookmarks per call with high accuracy and minimal token spend.
 */
export function buildCompactDigest(b: Bookmark, index: number): string {
  const cleanText = b.text.replace(/\s+/g, ' ').trim();
  const snippet =
    cleanText.length > 360
      ? `${cleanText.slice(0, 260)} … ${cleanText.slice(-90)}`
      : cleanText;

  const parts: string[] = [
    `[${index}] id=${b.id} | @${b.authorHandle}`,
  ];
  if (b.articleTitle && !snippet.startsWith(b.articleTitle)) {
    parts.push(`title="${b.articleTitle.slice(0, 80)}"`);
  }
  parts.push(`text="${snippet}"`);
  if (b.quoted?.text) {
    const q = b.quoted.text.replace(/\s+/g, ' ').trim().slice(0, 140);
    parts.push(`quote="@${b.quoted.authorHandle}: ${q}"`);
  }
  if (b.links?.length) {
    const linkStr = b.links
      .slice(0, 2)
      .map((l) => (l.title ? `${l.domain || ''}(${l.title.slice(0, 40)})` : l.domain || l.displayUrl.slice(0, 32)))
      .filter(Boolean)
      .join(', ');
    if (linkStr) parts.push(`links=[${linkStr}]`);
  }
  if (b.hashtags?.length) {
    parts.push(`#${b.hashtags.slice(0, 4).join(' #')}`);
  }
  if (b.media?.length) {
    parts.push(`media=${b.media[0].type}(${b.media.length})`);
  }
  if (b.nativeFolder) {
    parts.push(`native="${b.nativeFolder}"`);
  }
  return parts.join(' | ');
}

export function chunkArray<T>(arr: T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.min(40, size));
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += safeSize) {
    out.push(arr.slice(i, i + safeSize));
  }
  return out;
}

/**
 * Finds an existing folder matching by normalized name or strong substring overlap
 * to prevent taxonomy fragmentation ("AI 工具" vs "AI工具" vs "AI Tools").
 */
export function findSimilarFolder(name: string, folders: Folder[]): Folder | undefined {
  const norm = normalizeFolderName(name);
  if (!norm) return undefined;

  // 1. Exact normalized match
  for (const f of folders) {
    if (normalizeFolderName(f.name) === norm) return f;
  }

  // 2. Bilingual / synonym alias hints for common X bookmark themes
  const aliasGroups: string[][] = [
    ['ai工具', 'aitools', 'ai效率', 'ai效率工具', 'ai应用'],
    ['aiagent', 'ai智能体', 'agent', 'agents', 'agent工程', '智能体'],
    ['ai编程', 'aicoding', 'vibe编程', 'vibecoding', 'cursor', '编程工具'],
    ['大模型', 'llm', 'llms', '人工智能', 'ai研究', 'ai前沿', 'ai论文'],
    ['前端开发', 'frontend', 'web开发', 'react', '前端', 'web前端'],
    ['独立开发', 'indiehacker', 'indiehackers', '出海', 'saas', '一人公司', '创业'],
    ['ui设计', 'ux设计', 'uidesign', '产品设计', '设计灵感', 'design', '界面设计'],
    ['投资理财', 'investing', 'finance', '理财', '投资', '股票', 'etf', '宏观经济'],
    ['开源项目', 'github', 'opensource', '开源工具', '开源'],
    ['效率工具', 'productivity', '效率', '知识管理', 'pkm'],
    ['产品增长', 'growth', '产品经理', 'product', '营销', 'marketing', '运营'],
    ['健康生活', 'health', '睡眠', '运动', '健康'],
  ];

  for (const group of aliasGroups) {
    if (group.some((g) => norm === g || (norm.length >= 4 && g.includes(norm)))) {
      const hit = folders.find((f) => {
        const fn = normalizeFolderName(f.name);
        return group.some((g) => fn === g || (fn.length >= 4 && g.includes(fn)));
      });
      if (hit) return hit;
    }
  }

  // 3. Conservative substring containment only for longer specific names
  if (norm.length >= 4) {
    for (const f of folders) {
      const fn = normalizeFolderName(f.name);
      if (fn.length >= 4 && (norm.includes(fn) || fn.includes(norm))) {
        const ratio = Math.min(norm.length, fn.length) / Math.max(norm.length, fn.length);
        if (ratio >= 0.65) return f;
      }
    }
  }

  return undefined;
}

function langInstruction(lang: LLMSettings['outputLanguage']): string {
  if (lang === 'en') return 'Use concise English for folder names, tags, summary, and reason.';
  if (lang === 'mixed') return 'Use natural Chinese with standard English tech terms (e.g., "AI Agent", "React 前端").';
  return '文件夹名称、标签、摘要和理由请统一使用简洁自然的中文（可保留 AI/SaaS/UI/React 等通用缩写）。';
}

/**
 * Picks a diverse stratified sample so bootstrap taxonomy discovery sees the breadth
 * of the user's bookmark library instead of only the newest 30 tweets.
 */
function pickStratifiedSample(bookmarks: Bookmark[], maxCount: number): Bookmark[] {
  if (bookmarks.length <= maxCount) return bookmarks;
  const step = bookmarks.length / maxCount;
  const out: Bookmark[] = [];
  for (let i = 0; i < maxCount; i++) {
    out.push(bookmarks[Math.floor(i * step)]);
  }
  return out;
}

interface TaxonomySuggestion {
  folders: Array<{
    name: string;
    icon?: string;
    description?: string;
  }>;
}

interface BatchResponse {
  items: Array<{
    id?: string;
    idx?: number;
    folder: string;
    is_new?: boolean;
    icon?: string;
    description?: string;
    tags?: string[];
    confidence?: number;
    summary?: string;
    reason?: string;
  }>;
}

export interface RunClassificationCallbacks {
  onProgress: (progress: ClassificationProgress) => void;
  onBatchCommitted: (updatedBookmarks: Bookmark[], createdFolders: Folder[]) => Promise<void>;
  onRuleHit?: (ruleId: string, count: number) => void;
}

export interface RunClassificationOptions {
  bookmarks: Bookmark[];
  existingFolders: Folder[];
  rules: ClassificationRule[];
  settings: LLMSettings;
  signal?: AbortSignal;
  isPaused?: () => boolean;
}

export async function runClassificationJob(
  opts: RunClassificationOptions,
  cb: RunClassificationCallbacks,
): Promise<{
  progress: ClassificationProgress;
  updatedBookmarks: Bookmark[];
  createdFolders: Folder[];
}> {
  const { bookmarks, existingFolders, rules, settings, signal } = opts;
  const startedAt = Date.now();
  const jobId = makeId('job');

  const progress: ClassificationProgress = {
    jobId,
    state: 'running',
    phase: 'rules',
    total: bookmarks.length,
    processed: 0,
    ruleMatched: 0,
    llmProcessed: 0,
    failed: 0,
    newFoldersCreated: [],
    startedAt,
    estimatedTokens: 0,
    itemsPerSec: 0,
    currentBatch: 0,
    totalBatches: 0,
    recentLogs: [],
  };

  const log = (level: 'info' | 'success' | 'warn' | 'error', text: string) => {
    progress.recentLogs = [
      { ts: Date.now(), level, text },
      ...progress.recentLogs.slice(0, 39),
    ];
    const elapsedSec = Math.max(0.2, (Date.now() - startedAt) / 1000);
    progress.itemsPerSec = Number((progress.processed / elapsedSec).toFixed(2));
    cb.onProgress({ ...progress });
  };

  // Live mutable taxonomy snapshot shared across concurrent workers
  const workingFolders: Folder[] = existingFolders.map((f) => ({ ...f }));
  const createdFolders: Folder[] = [];
  const allUpdated: Bookmark[] = [];

  const getOrRegisterFolder = (
    rawName: string,
    meta?: { icon?: string; color?: string; description?: string },
    createdBy: Folder['createdBy'] = 'ai',
    commitReal = false,
  ): { folder: Folder; isNew: boolean } => {
    const cleanName = rawName.trim().slice(0, 24) || '未归类精选';
    const existing = findSimilarFolder(cleanName, workingFolders);
    if (existing) return { folder: existing, isNew: false };

    const usedColors = workingFolders.map((f) => f.color);
    const folder: Folder = {
      id: makeId('fld'),
      name: cleanName,
      icon: meta?.icon && meta.icon.length <= 4 ? meta.icon : FOLDER_ICONS[workingFolders.length % FOLDER_ICONS.length],
      color: meta?.color || pickColor(usedColors, workingFolders.length),
      description: meta?.description?.slice(0, 80),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      createdBy,
      sortOrder: workingFolders.length,
    };

    if (commitReal) {
      workingFolders.push(folder);
      createdFolders.push(folder);
      if (!progress.newFoldersCreated.includes(folder.name)) {
        progress.newFoldersCreated.push(folder.name);
      }
    }
    return { folder, isNew: true };
  };

  // In Review mode, track proposed virtual folders so all concurrent batches agree on names
  const proposedVirtualFolders: Folder[] = [];
  const resolveProposedFolder = (
    rawName: string,
    meta?: { icon?: string; color?: string; description?: string },
  ): { folderId?: string; folderName: string; isNew: boolean; meta: { icon: string; color: string; description: string } } => {
    const cleanName = rawName.trim().slice(0, 24) || '综合精选';
    const existing = findSimilarFolder(cleanName, workingFolders);
    if (existing) {
      return {
        folderId: existing.id,
        folderName: existing.name,
        isNew: false,
        meta: {
          icon: existing.icon,
          color: existing.color,
          description: existing.description || '',
        },
      };
    }
    const existingVirtual = findSimilarFolder(cleanName, proposedVirtualFolders);
    if (existingVirtual) {
      return {
        folderId: undefined,
        folderName: existingVirtual.name,
        isNew: true,
        meta: {
          icon: existingVirtual.icon,
          color: existingVirtual.color,
          description: existingVirtual.description || '',
        },
      };
    }
    const totalActive = workingFolders.length + proposedVirtualFolders.length;
    const withinBudget =
      settings.allowNewFolders &&
      proposedVirtualFolders.length < Math.max(0, settings.maxNewFolders) &&
      totalActive < (settings.maxTotalFolders || 24);
    if (!withinBudget && totalActive > 0) {
      const fallback = workingFolders[0] || proposedVirtualFolders[0];
      return {
        folderId: workingFolders.length ? fallback.id : undefined,
        folderName: fallback.name,
        isNew: !workingFolders.length,
        meta: {
          icon: fallback.icon,
          color: fallback.color,
          description: fallback.description || '',
        },
      };
    }
    const usedColors = [...workingFolders, ...proposedVirtualFolders].map((f) => f.color);
    const vf: Folder = {
      id: makeId('vfld'),
      name: cleanName,
      icon: meta?.icon && meta.icon.length <= 4 ? meta.icon : FOLDER_ICONS[(workingFolders.length + proposedVirtualFolders.length) % FOLDER_ICONS.length],
      color: meta?.color || pickColor(usedColors, workingFolders.length + proposedVirtualFolders.length),
      description: meta?.description?.slice(0, 80) || '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      createdBy: 'ai',
      sortOrder: workingFolders.length + proposedVirtualFolders.length,
    };
    proposedVirtualFolders.push(vf);
    if (!progress.newFoldersCreated.includes(vf.name)) {
      progress.newFoldersCreated.push(vf.name);
    }
    return {
      folderId: undefined,
      folderName: vf.name,
      isNew: true,
      meta: { icon: vf.icon, color: vf.color, description: vf.description || '' },
    };
  };

  // ---------------- STAGE 0: Fast Local Rules Pre-Pass (<1ms, 0 tokens) ----------------
  let remaining = bookmarks;
  if (settings.useRulesFirst && rules.some((r) => r.enabled)) {
    progress.phase = 'rules';
    log('info', `正在执行本地规则快分（${rules.filter((r) => r.enabled).length} 条启用）...`);
    const ruleUpdated: Bookmark[] = [];
    const ruleCreated: Folder[] = [];
    const hitCounts = new Map<string, number>();
    const unmatched: Bookmark[] = [];

    for (const bm of bookmarks) {
      const hit = matchBookmarkAgainstRules(bm, rules);
      if (hit) {
        const { folder, isNew } = getOrRegisterFolder(
          hit.folderName,
          { icon: hit.folderIcon, color: hit.folderColor },
          'rule',
          true,
        );
        if (isNew) ruleCreated.push(folder);
        const mergedTags = Array.from(new Set([...(bm.tags || []), ...hit.tags]));
        const next: Bookmark = {
          ...bm,
          folderId: folder.id,
          tags: mergedTags,
          aiStatus: 'rule',
          aiConfidence: 1,
          aiReason: `命中规则「${hit.rule.name}」`,
          proposal: null,
        };
        ruleUpdated.push(next);
        allUpdated.push(next);
        progress.processed++;
        progress.ruleMatched++;
        hitCounts.set(hit.rule.id, (hitCounts.get(hit.rule.id) || 0) + 1);
      } else {
        unmatched.push(bm);
      }
    }

    if (ruleUpdated.length) {
      await cb.onBatchCommitted(ruleUpdated, ruleCreated);
      for (const [rid, cnt] of hitCounts) cb.onRuleHit?.(rid, cnt);
      log('success', `规则瞬时命中 ${ruleUpdated.length} 条（0 Token），剩余 ${unmatched.length} 条交给大模型`);
    }
    remaining = unmatched;
  }

  if (!remaining.length) {
    progress.phase = 'complete';
    progress.state = 'done';
    progress.finishedAt = Date.now();
    log('success', '全部书签已完成分类！');
    return { progress, updatedBookmarks: allUpdated, createdFolders };
  }

  // ---------------- STAGE 1: Optional Bootstrap Taxonomy Discovery ----------------
  // When starting fresh (no existing folders) with enough bookmarks, discover a clean
  // coherent taxonomy once upfront so parallel batches never fragment folder names!
  if (
    settings.allowNewFolders &&
    workingFolders.length === 0 &&
    remaining.length >= 10
  ) {
    if (signal?.aborted) {
      progress.state = 'cancelled';
      progress.finishedAt = Date.now();
      return { progress, updatedBookmarks: allUpdated, createdFolders };
    }

    progress.phase = 'taxonomy';
    const sample = pickStratifiedSample(remaining, 36);
    log('info', `冷启动全局聚类：正在抽样 ${sample.length} 条书签构建初始分类体系...`);

    const targetRange =
      remaining.length <= 30 ? '5-8' : remaining.length <= 120 ? '7-11' : '8-14';
    const sysPrompt = [
      'You are an expert personal knowledge architect (like Dewey & Tweetsmash).',
      'Design a crisp, mutually exclusive, high-recall folder taxonomy for the user’s X bookmarks.',
      langInstruction(settings.outputLanguage),
      settings.customInstructions ? `User preference: ${settings.customInstructions}` : '',
      'Return strictly JSON: {"folders":[{"name":"...","icon":"single emoji","description":"short <=20 word scope"}]}',
      `Create ${targetRange} well-balanced folders. Avoid vague buckets like "其他/Misc" unless strictly necessary. Avoid overlapping names.`,
    ]
      .filter(Boolean)
      .join('\n');

    const userPrompt = sample.map((b, i) => buildCompactDigest(b, i)).join('\n');
    progress.estimatedTokens += estimateTokens(sysPrompt + userPrompt);

    try {
      const res = await callLLM(
        settings,
        { system: sysPrompt, user: userPrompt, expectJson: true, maxTokens: 1200 },
        { signal },
      );
      if (res.usage?.totalTokens) {
        progress.estimatedTokens = progress.estimatedTokens - estimateTokens(sysPrompt + userPrompt) + res.usage.totalTokens;
      } else {
        progress.estimatedTokens += estimateTokens(res.rawText);
      }

      const parsed = extractJsonObject<TaxonomySuggestion>(res.rawText);
      const list = Array.isArray(parsed?.folders) ? parsed.folders : [];
      const maxSeed = Math.min(list.length, Math.max(4, settings.maxNewFolders));

      const seededFolders: Folder[] = [];
      for (let i = 0; i < maxSeed; i++) {
        const f = list[i];
        if (!f?.name) continue;
        if (settings.applyMode === 'auto') {
          const { folder, isNew } = getOrRegisterFolder(
            f.name,
            { icon: f.icon, description: f.description },
            'ai',
            true,
          );
          if (isNew) seededFolders.push(folder);
        } else {
          resolveProposedFolder(f.name, { icon: f.icon, description: f.description });
        }
      }

      if (seededFolders.length) {
        await cb.onBatchCommitted([], seededFolders);
      }
      const names = (settings.applyMode === 'auto' ? workingFolders : proposedVirtualFolders)
        .map((f) => `${f.icon}${f.name}`)
        .join('、');
      log('success', `初始分类体系已就绪（${res.latencyMs}ms）：${names}`);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        progress.state = 'cancelled';
        progress.finishedAt = Date.now();
        return { progress, updatedBookmarks: allUpdated, createdFolders };
      }
      log('warn', `全局聚类跳过，将直接进入批处理分类（${err?.message || err}）`);
    }
  }

  // ---------------- STAGE 2: Concurrent Micro-Batch Classification ----------------
  const batches = chunkArray(remaining, settings.batchSize);
  progress.phase = 'batches';
  progress.totalBatches = batches.length;
  log(
    'info',
    `开始并发批处理：共 ${remaining.length} 条 · ${batches.length} 批 · 每批 ${settings.batchSize} 条 · 并发 ${Math.min(settings.concurrency, batches.length)} 路`,
  );

  let nextBatchIdx = 0;
  let newFoldersBudget = settings.allowNewFolders ? Math.max(0, settings.maxNewFolders) : 0;
  const maxTotal = settings.maxTotalFolders || 24;

  const waitIfPaused = async () => {
    while (opts.isPaused?.()) {
      if (progress.state !== 'paused') {
        progress.state = 'paused';
        cb.onProgress({ ...progress });
      }
      await new Promise((r) => setTimeout(r, 250));
      if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    }
    if (progress.state === 'paused') {
      progress.state = 'running';
      cb.onProgress({ ...progress });
    }
  };

  const buildTaxonomyText = () => {
    const active =
      settings.applyMode === 'auto'
        ? workingFolders
        : [...workingFolders, ...proposedVirtualFolders];
    if (!active.length) return '(None yet — propose crisp, reusable categories.)';
    return active
      .map((f) => `- ${f.icon} ${f.name}${f.description ? `: ${f.description}` : ''}`)
      .join('\n');
  };

  const processBatch = async (batchIdx: number) => {
    const batch = batches[batchIdx];
    const idToBookmark = new Map<string, Bookmark>();
    const idxToBookmark = new Map<number, Bookmark>();
    batch.forEach((b, i) => {
      idToBookmark.set(b.id, b);
      idxToBookmark.set(i, b);
    });

    const activeCount =
      settings.applyMode === 'auto'
        ? workingFolders.length
        : workingFolders.length + proposedVirtualFolders.length;
    const canCreateNew =
      settings.allowNewFolders &&
      newFoldersBudget > 0 &&
      activeCount < maxTotal;

    const sysPrompt = [
      'You are an ultra-fast, high-precision X bookmark classifier.',
      'Assign EVERY input bookmark to the single BEST-matching folder from the existing taxonomy below.',
      canCreateNew
        ? 'ONLY create a new folder if NO existing folder reasonably fits. New names must be concise, reusable topic categories (not one-off tweets). Limit new folders strictly.'
        : 'Do NOT invent new folders; pick the closest existing folder.',
      langInstruction(settings.outputLanguage),
      settings.customInstructions ? `User preference: ${settings.customInstructions}` : '',
      '',
      'EXISTING FOLDERS:',
      buildTaxonomyText(),
      '',
      'Return strictly valid JSON with NO markdown and NO extra commentary:',
      `{"items":[{"idx":0,"id":"...","folder":"exact folder name","is_new":false,"icon":"emoji if new","description":"brief scope if new","tags":["tag1","tag2"],"confidence":0.92${settings.generateSummary ? ',"summary":"1 concise line"' : ''},"reason":"<=12 words"}]}`,
      `IMPORTANT: Return exactly ${batch.length} entries in "items" preserving idx and id.`,
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    const userPrompt = batch.map((b, i) => buildCompactDigest(b, i)).join('\n');
    const approxInTokens = estimateTokens(sysPrompt + userPrompt);

    try {
      const res = await callLLM(
        settings,
        {
          system: sysPrompt,
          user: userPrompt,
          expectJson: true,
          maxTokens: Math.min(8192, Math.max(1200, batch.length * (settings.generateSummary ? 180 : 120))),
        },
        { signal },
      );

      progress.estimatedTokens += res.usage?.totalTokens || approxInTokens + estimateTokens(res.rawText);

      const parsed = extractJsonObject<BatchResponse>(res.rawText);
      const items = Array.isArray(parsed?.items) ? parsed.items : [];

      const batchUpdated: Bookmark[] = [];
      const batchCreatedFolders: Folder[] = [];
      const handledIds = new Set<string>();

      for (const item of items) {
        const bm =
          (item.id && idToBookmark.get(String(item.id))) ||
          (typeof item.idx === 'number' && idxToBookmark.get(item.idx));
        if (!bm || handledIds.has(bm.id)) continue;
        handledIds.add(bm.id);

        const rawFolder = String(item.folder || '').trim();
        const tags = Array.isArray(item.tags)
          ? item.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 4)
          : [];
        const confidence = Math.max(
          0,
          Math.min(1, Number.isFinite(Number(item.confidence)) ? Number(item.confidence) : 0.8),
        );
        const reason = item.reason ? String(item.reason).trim().slice(0, 80) : undefined;
        const summary = settings.generateSummary && item.summary
          ? String(item.summary).trim().slice(0, 140)
          : bm.summary;

        if (settings.applyMode === 'auto') {
          let folder: Folder;
          let isNew = false;
          const existingMatch = findSimilarFolder(rawFolder, workingFolders);
          if (existingMatch) {
            folder = existingMatch;
          } else if (settings.allowNewFolders && newFoldersBudget > 0 && workingFolders.length < maxTotal) {
            const resF = getOrRegisterFolder(
              rawFolder,
              { icon: item.icon, description: item.description },
              'ai',
              true,
            );
            folder = resF.folder;
            isNew = resF.isNew;
            if (isNew) {
              newFoldersBudget--;
              batchCreatedFolders.push(folder);
            }
          } else if (workingFolders.length > 0) {
            folder = workingFolders[0];
          } else {
            const resF = getOrRegisterFolder(rawFolder || '综合精选', { icon: '🗂️' }, 'ai', true);
            folder = resF.folder;
            if (resF.isNew) batchCreatedFolders.push(folder);
          }

          const next: Bookmark = {
            ...bm,
            folderId: folder.id,
            tags: Array.from(new Set([...(bm.tags || []), ...tags])).slice(0, 6),
            summary,
            aiStatus: 'categorized',
            aiConfidence: confidence,
            aiReason: reason,
            proposal: null,
          };
          batchUpdated.push(next);
          allUpdated.push(next);
        } else {
          // Review mode: stage proposal cleanly without mutating user folders yet
          const resolved = resolveProposedFolder(rawFolder, {
            icon: item.icon,
            description: item.description,
          });
          const proposal: AIProposal = {
            suggestedFolderId: resolved.folderId,
            suggestedFolderName: resolved.folderName,
            isNewFolder: resolved.isNew,
            newFolderMeta: resolved.isNew ? resolved.meta : undefined,
            tags,
            summary,
            confidence,
            reason,
            providerModel: settings.model,
            createdAt: Date.now(),
          };
          const next: Bookmark = {
            ...bm,
            aiStatus: 'staged',
            proposal,
          };
          batchUpdated.push(next);
          allUpdated.push(next);
        }
        progress.processed++;
        progress.llmProcessed++;
      }

      const missed = batch.length - handledIds.size;
      if (missed > 0) {
        progress.failed += missed;
        progress.processed += missed;
      }

      progress.currentBatch++;
      if (batchUpdated.length || batchCreatedFolders.length) {
        await cb.onBatchCommitted(batchUpdated, batchCreatedFolders);
      }

      const newTxt = batchCreatedFolders.length
        ? ` · 新建 ${batchCreatedFolders.map((f) => `${f.icon}${f.name}`).join('、')}`
        : '';
      log(
        missed > 0 ? 'warn' : 'success',
        `第 ${batchIdx + 1}/${batches.length} 批完成（${batchUpdated.length}/${batch.length} 条 · ${res.latencyMs}ms${newTxt}）`,
      );
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      progress.failed += batch.length;
      progress.processed += batch.length;
      progress.currentBatch++;
      log('error', `第 ${batchIdx + 1}/${batches.length} 批失败：${err?.message || String(err)}`);
    }
  };

  const workerCount = Math.max(1, Math.min(6, settings.concurrency || 3, batches.length));
  try {
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (true) {
          await waitIfPaused();
          const idx = nextBatchIdx++;
          if (idx >= batches.length) break;
          await processBatch(idx);
        }
      }),
    );
    progress.phase = 'complete';
    progress.state = progress.failed === remaining.length && remaining.length > 0 ? 'error' : 'done';
    progress.finishedAt = Date.now();
    const totalSec = ((progress.finishedAt - startedAt) / 1000).toFixed(1);
    log(
      progress.state === 'error' ? 'error' : 'success',
      `任务结束：共处理 ${progress.processed} 条（规则 ${progress.ruleMatched} + LLM ${progress.llmProcessed}，失败 ${progress.failed}），耗时 ${totalSec}s`,
    );
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      progress.state = 'cancelled';
      progress.finishedAt = Date.now();
      log('warn', '分类任务已手动停止（已完成批次已实时保存）。');
    } else {
      progress.state = 'error';
      progress.errorMessage = err?.message || String(err);
      progress.finishedAt = Date.now();
      log('error', `任务中断：${progress.errorMessage}`);
    }
  }

  return { progress, updatedBookmarks: allUpdated, createdFolders };
}

export interface FolderMergeSuggestion {
  keepFolderId: string;
  keepName: string;
  mergeFolderIds: string[];
  mergeNames: string[];
  reason: string;
}

/**
 * 1-Click AI Taxonomy Optimizer: detects overlapping or redundant folders and
 * suggests clean merges so the library stays well-organized over time.
 */
export async function suggestFolderConsolidation(
  folders: Folder[],
  bookmarks: Bookmark[],
  settings: LLMSettings,
): Promise<FolderMergeSuggestion[]> {
  if (folders.length < 2) return [];
  const counts = new Map<string, number>();
  const samples = new Map<string, string[]>();
  for (const b of bookmarks) {
    if (!b.folderId) continue;
    counts.set(b.folderId, (counts.get(b.folderId) || 0) + 1);
    const list = samples.get(b.folderId) || [];
    if (list.length < 2) {
      list.push(b.text.replace(/\s+/g, ' ').slice(0, 60));
      samples.set(b.folderId, list);
    }
  }

  const folderSummary = folders
    .map(
      (f) =>
        `id=${f.id} | name="${f.name}" | count=${counts.get(f.id) || 0} | samples=${JSON.stringify(samples.get(f.id) || [])}`,
    )
    .join('\n');

  const res = await callLLM(settings, {
    system: [
      'You are a bookmark taxonomy editor.',
      'Inspect the folders below and suggest merges ONLY for clearly overlapping, duplicate, or tiny redundant folders.',
      'Do NOT merge genuinely distinct topics. Return strictly JSON:',
      '{"merges":[{"keep_id":"...","keep_name":"...","merge_ids":["..."],"reason":"short reason in Chinese"}]}',
      'Return {"merges":[]} if the folders are already clean.',
    ].join('\n'),
    user: folderSummary,
    expectJson: true,
    maxTokens: 1200,
  });

  const parsed = extractJsonObject<{
    merges?: Array<{ keep_id: string; keep_name?: string; merge_ids: string[]; reason?: string }>;
  }>(res.rawText);

  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: FolderMergeSuggestion[] = [];
  for (const m of parsed?.merges || []) {
    const keep = byId.get(m.keep_id);
    if (!keep || !Array.isArray(m.merge_ids)) continue;
    const mergeFolders = m.merge_ids
      .filter((id) => id !== keep.id && byId.has(id))
      .map((id) => byId.get(id)!);
    if (!mergeFolders.length) continue;
    out.push({
      keepFolderId: keep.id,
      keepName: m.keep_name?.trim() || keep.name,
      mergeFolderIds: mergeFolders.map((f) => f.id),
      mergeNames: mergeFolders.map((f) => f.name),
      reason: m.reason || '主题高度重叠',
    });
  }
  return out;
}

/**
 * Tweetsmash-style Cmd+K AI Q&A over local bookmark library.
 * Uses local keyword/token scoring to retrieve top relevant bookmarks, then
 * synthesizes a grounded answer citing clickable bookmark IDs.
 */
export async function askLibraryAI(
  question: string,
  bookmarks: Bookmark[],
  folders: Folder[],
  settings: LLMSettings,
): Promise<{ answer: string; citedBookmarks: Bookmark[]; latencyMs: number }> {
  const folderById = new Map(folders.map((f) => [f.id, f.name]));
  const qTokens = question
    .toLowerCase()
    .split(/[\s,，。？！?!、/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  // Also add 2-char CJK bigrams for Chinese queries without spaces
  const cjkChars = question.replace(/[^\u4e00-\u9fff]/g, '');
  for (let i = 0; i < cjkChars.length - 1; i++) {
    qTokens.push(cjkChars.slice(i, i + 2));
  }

  const scored = bookmarks.map((b) => {
    const hay = [
      b.text,
      b.articleTitle || '',
      b.authorName,
      b.authorHandle,
      b.summary || '',
      b.notes || '',
      b.tags.join(' '),
      b.hashtags.join(' '),
      folderById.get(b.folderId || '') || '',
      b.links.map((l) => `${l.title || ''} ${l.domain || ''}`).join(' '),
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;
    for (const tok of qTokens) {
      if (hay.includes(tok)) {
        score += tok.length >= 3 ? 3 : 2;
      }
    }
    // Slight recency boost so broad queries like "最近收藏了什么" work naturally
    const ageDays = (Date.now() - (b.bookmarkedAt || b.syncedAt)) / 86400_000;
    score += Math.max(0, 1.5 - ageDays * 0.05);
    return { b, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 24).map((s) => s.b);

  const context = top
    .map((b, i) => {
      const f = folderById.get(b.folderId || '') || '未分类';
      return `[#${i + 1}] id=${b.id} | folder=${f} | @${b.authorHandle}: ${b.text.replace(/\s+/g, ' ').slice(0, 260)}`;
    })
    .join('\n');

  const res = await callLLM(settings, {
    system: [
      'You are Tweetsmash-style AI librarian for the user’s X bookmarks.',
      'Answer the question concisely in Chinese using ONLY the retrieved bookmarks below.',
      'Cite relevant bookmarks inline using [#1], [#2], etc. Do NOT hallucinate bookmarks not listed.',
      'If none match well, say so honestly and suggest related themes found.',
    ].join('\n'),
    user: `问题：${question}\n\n候选书签：\n${context}`,
    expectJson: false,
    maxTokens: 900,
  });

  const citedIdx = new Set<number>();
  for (const m of res.rawText.matchAll(/\[#(\d+)\]/g)) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < top.length) citedIdx.add(idx);
  }
  const citedBookmarks = citedIdx.size
    ? Array.from(citedIdx).map((i) => top[i])
    : top.slice(0, 5);

  return {
    answer: res.rawText.trim(),
    citedBookmarks,
    latencyMs: res.latencyMs,
  };
}
