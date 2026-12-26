import type { LLMSettings, ProviderPreset } from './types.ts';

export const FOLDER_COLORS = [
  '#4F46E5', // Indigo
  '#0EA5E9', // Sky
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#EC4899', // Pink
  '#8B5CF6', // Violet
  '#EF4444', // Coral/Red
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#6366F1', // Periwinkle
  '#06B6D4', // Cyan
  '#84CC16', // Lime
];

export const FOLDER_ICONS = [
  '🤖', '💻', '🧠', '🚀', '🎨', '📈', '📚', '🛠️',
  '💡', '📝', '🎬', '🔬', '💰', '🧩', '🌐', '📰',
  '⚡', '🎯', '🏗️', '🔐', '📊', '🎧', '🧪', '🗂️',
];

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'sk-...',
    speedHint: '性价比极高 · 中文极准',
    requiresKey: true,
    docsUrl: 'https://platform.deepseek.com/',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'gemini-native',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIza...',
    speedHint: '超快吞吐 · 原生 Schema 结构化输出',
    requiresKey: true,
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o-mini'],
    keyPlaceholder: 'sk-proj-...',
    speedHint: '稳定准确 · 结构化输出极佳',
    requiresKey: true,
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    protocol: 'openai-compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    suggestedModels: [
      'Qwen/Qwen2.5-7B-Instruct',
      'Qwen/Qwen2.5-32B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
    keyPlaceholder: 'sk-...',
    speedHint: '国内直连飞快 · 多模型可选',
    requiresKey: true,
    docsUrl: 'https://siliconflow.cn/',
  },
  {
    id: 'groq',
    name: 'Groq',
    protocol: 'openai-compat',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    keyPlaceholder: 'gsk_...',
    speedHint: '极速推理 · 毫秒级响应',
    requiresKey: true,
    docsUrl: 'https://console.groq.com/',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    suggestedModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4.1-mini',
      'deepseek/deepseek-chat-v3-0324',
      'anthropic/claude-haiku-4.5',
    ],
    keyPlaceholder: 'sk-or-...',
    speedHint: '一键切换全网主流模型',
    requiresKey: true,
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    protocol: 'openai-compat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    suggestedModels: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
    keyPlaceholder: 'xxx.xxx',
    speedHint: '国内直连 · Flash 免费高速',
    requiresKey: true,
    docsUrl: 'https://open.bigmodel.cn/',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic-native',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-haiku-4-5-20251001',
    suggestedModels: ['claude-haiku-4-5-20251001', 'claude-sonnet-4-5-20250929'],
    keyPlaceholder: 'sk-ant-...',
    speedHint: '语义理解细腻 · Haiku 高速准确',
    requiresKey: true,
    docsUrl: 'https://console.anthropic.com/',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    protocol: 'openai-compat',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    suggestedModels: ['qwen2.5:7b', 'qwen2.5:14b', 'llama3.2:latest'],
    keyPlaceholder: '无需 Key（留空即可）',
    speedHint: '完全离线隐私 · 零 API 成本',
    requiresKey: false,
    docsUrl: 'https://ollama.com/',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容',
    protocol: 'openai-compat',
    baseUrl: '',
    defaultModel: '',
    suggestedModels: [],
    keyPlaceholder: 'sk-...',
    speedHint: '兼容 OneAPI / NewAPI / vLLM / LM Studio',
    requiresKey: false,
    docsUrl: '',
  },
];

export const DEFAULT_SETTINGS: LLMSettings = {
  presetId: 'deepseek',
  protocol: 'openai-compat',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  temperature: 0.15,
  batchSize: 15,
  concurrency: 3,
  maxNewFolders: 10,
  maxTotalFolders: 22,
  allowNewFolders: true,
  applyMode: 'review',
  outputLanguage: 'zh',
  generateSummary: false,
  useRulesFirst: true,
  customInstructions: '',
  minAutoAcceptConfidence: 0.78,
  theme: 'system',
  autoScrollMaxItems: 0, // 0 = unlimited (fetch ALL bookmarks)
};

export function pickColor(existingColors: string[], seedIndex = 0): string {
  const used = new Set(existingColors.map((c) => c.toUpperCase()));
  for (const c of FOLDER_COLORS) {
    if (!used.has(c.toUpperCase())) return c;
  }
  return FOLDER_COLORS[seedIndex % FOLDER_COLORS.length];
}

export function normalizeFolderName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_\-·・/\\|]+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
