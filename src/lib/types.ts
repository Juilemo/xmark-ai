export type MediaType = 'photo' | 'video' | 'animated_gif';

export interface BookmarkMedia {
  type: MediaType;
  url: string;
  previewUrl?: string;
  altText?: string;
}

export interface BookmarkLink {
  url: string;
  displayUrl: string;
  title?: string;
  description?: string;
  domain?: string;
}

export interface QuotedTweet {
  id: string;
  authorName: string;
  authorHandle: string;
  text: string;
  url: string;
}

export interface BookmarkMetrics {
  likes: number;
  retweets: number;
  replies: number;
  bookmarks: number;
  views?: number;
}

export interface AIProposal {
  suggestedFolderId?: string;
  suggestedFolderName: string;
  isNewFolder: boolean;
  newFolderMeta?: {
    icon: string;
    color: string;
    description: string;
  };
  tags: string[];
  summary?: string;
  confidence: number;
  reason?: string;
  providerModel: string;
  createdAt: number;
}

export interface Bookmark {
  id: string; // Tweet rest_id
  url: string;
  authorName: string;
  authorHandle: string; // without @
  authorAvatar?: string;
  authorVerified?: boolean;
  text: string; // Full text (prefers note_tweet / article text)
  isNoteTweet?: boolean;
  articleTitle?: string;
  quoted?: QuotedTweet;
  media: BookmarkMedia[];
  links: BookmarkLink[];
  hashtags: string[];
  lang?: string;
  metrics: BookmarkMetrics;
  createdAt: number; // Tweet creation timestamp (ms)
  bookmarkedAt: number; // Order / capture timestamp (ms)
  syncedAt: number;
  nativeFolder?: string; // X native folder label if captured
  // Organization fields
  folderId: string | null;
  tags: string[];
  summary?: string;
  notes?: string;
  favorite?: boolean;
  read?: boolean;
  locked?: boolean; // Prevent AI overwrite
  // AI workflow
  aiStatus: 'none' | 'staged' | 'categorized' | 'rule';
  aiConfidence?: number;
  aiReason?: string;
  proposal?: AIProposal | null;
  syncedToXFolder?: string; // Last X native folder name pushed via UI sync
  syncedToXAt?: number;
  contentHash?: string;
  source?: 'x-graphql' | 'x-dom' | 'import' | 'sample';
}

export interface Folder {
  id: string;
  name: string;
  icon: string;
  color: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  createdBy: 'user' | 'ai' | 'rule' | 'native';
  sortOrder: number;
}

export type RuleField = 'any' | 'text' | 'author' | 'domain' | 'hashtag' | 'nativeFolder';
export type RuleOperator = 'contains' | 'equals' | 'regex';

export interface ClassificationRule {
  id: string;
  name: string;
  enabled: boolean;
  field: RuleField;
  operator: RuleOperator;
  pattern: string;
  folderName: string;
  folderIcon?: string;
  folderColor?: string;
  tags: string[];
  hitCount?: number;
  createdAt: number;
}

export type ProviderProtocol = 'openai-compat' | 'gemini-native' | 'anthropic-native';

export interface ProviderPreset {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  keyPlaceholder: string;
  speedHint: string;
  requiresKey: boolean;
  docsUrl: string;
}

export interface LLMSettings {
  presetId: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  // Classification tuning
  batchSize: number; // 5..30
  concurrency: number; // 1..6
  maxNewFolders: number; // soft cap per run (0..20)
  maxTotalFolders: number; // soft cap total taxonomy size (e.g. 24)
  allowNewFolders: boolean;
  applyMode: 'review' | 'auto';
  outputLanguage: 'zh' | 'en' | 'mixed';
  generateSummary: boolean;
  useRulesFirst: boolean;
  customInstructions: string;
  minAutoAcceptConfidence: number; // e.g. 0.75
  theme: 'system' | 'light' | 'dark';
  autoScrollMaxItems: number;
}

export interface SyncStatus {
  state: 'idle' | 'running' | 'paused' | 'done';
  capturedThisRun: number;
  totalInDb: number;
  lastSyncAt: number | null;
  message?: string;
}

export interface ClassificationProgress {
  jobId: string;
  state: 'running' | 'paused' | 'done' | 'error' | 'cancelled';
  phase: 'rules' | 'taxonomy' | 'batches' | 'consolidate' | 'complete';
  total: number;
  processed: number;
  ruleMatched: number;
  llmProcessed: number;
  failed: number;
  newFoldersCreated: string[];
  startedAt: number;
  finishedAt?: number;
  estimatedTokens: number;
  itemsPerSec: number;
  currentBatch: number;
  totalBatches: number;
  recentLogs: Array<{ ts: number; level: 'info' | 'success' | 'warn' | 'error'; text: string }>;
  errorMessage?: string;
}

export interface PushToXItem {
  tweetId: string;
  folderName: string; // normalized target name (<= 25 chars for X)
  url: string;
}

export interface PushToXPlan {
  id: string;
  createdAt: number;
  includeEmoji: boolean;
  folders: string[]; // unique target folder names in order
  items: PushToXItem[];
}

export type DashboardView =
  | 'all'
  | 'uncategorized'
  | 'review'
  | 'digest'
  | 'favorites'
  | 'recent'
  | 'rules'
  | 'settings';
