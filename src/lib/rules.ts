import type { Bookmark, ClassificationRule } from './types.ts';

export interface RuleMatchResult {
  rule: ClassificationRule;
  folderName: string;
  folderIcon?: string;
  folderColor?: string;
  tags: string[];
}

function getFieldValues(b: Bookmark, field: ClassificationRule['field']): string[] {
  switch (field) {
    case 'author':
      return [b.authorHandle, b.authorName, `@${b.authorHandle}`].filter(Boolean);
    case 'domain':
      return b.links
        .map((l) => l.domain || extractDomain(l.url))
        .filter((d): d is string => Boolean(d));
    case 'hashtag':
      return b.hashtags.map((h) => h.replace(/^#/, ''));
    case 'nativeFolder':
      return b.nativeFolder ? [b.nativeFolder] : [];
    case 'text':
      return [b.text, b.articleTitle || '', b.quoted?.text || ''].filter(Boolean);
    case 'any':
    default:
      return [
        b.text,
        b.articleTitle || '',
        b.authorHandle,
        b.authorName,
        b.quoted?.text || '',
        b.nativeFolder || '',
        ...b.hashtags,
        ...b.links.map((l) => `${l.domain || ''} ${l.title || ''} ${l.url}`),
      ].filter(Boolean);
  }
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function testPattern(value: string, operator: ClassificationRule['operator'], pattern: string): boolean {
  const cleanPattern = pattern.trim();
  if (!cleanPattern) return false;
  if (operator === 'regex') {
    try {
      return new RegExp(cleanPattern, 'i').test(value);
    } catch {
      return false;
    }
  }
  const lv = value.toLowerCase();
  const lp = cleanPattern.toLowerCase();
  if (operator === 'equals') {
    return lv === lp || lv === lp.replace(/^@/, '') || lv === lp.replace(/^#/, '');
  }
  // Support OR with `|` for convenience in `contains` mode
  if (lp.includes('|')) {
    return lp
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((part) => lv.includes(part));
  }
  return lv.includes(lp);
}

export function matchBookmarkAgainstRules(
  bookmark: Bookmark,
  rules: ClassificationRule[],
): RuleMatchResult | null {
  for (const rule of rules) {
    if (!rule.enabled || !rule.pattern.trim() || !rule.folderName.trim()) continue;
    const values = getFieldValues(bookmark, rule.field);
    const hit = values.some((val) => testPattern(val, rule.operator, rule.pattern));
    if (hit) {
      return {
        rule,
        folderName: rule.folderName.trim(),
        folderIcon: rule.folderIcon,
        folderColor: rule.folderColor,
        tags: rule.tags.filter(Boolean),
      };
    }
  }
  return null;
}

export const STARTER_RULES: Omit<ClassificationRule, 'id' | 'createdAt'>[] = [
  {
    name: 'GitHub 开源项目',
    enabled: false,
    field: 'domain',
    operator: 'contains',
    pattern: 'github.com',
    folderName: '开源项目与工具',
    folderIcon: '🛠️',
    folderColor: '#10B981',
    tags: ['GitHub', '开源'],
  },
  {
    name: 'arXiv 论文',
    enabled: false,
    field: 'domain',
    operator: 'contains',
    pattern: 'arxiv.org|huggingface.co/papers',
    folderName: 'AI 论文与研究',
    folderIcon: '🔬',
    folderColor: '#8B5CF6',
    tags: ['论文'],
  },
];
