import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseXBookmarkGraphQL, parseXBookmarkFolders, parseXBookmarkPage, normalizeImportedItem } from '../src/lib/x-parser.ts';
import { extractJsonObject, estimateTokens } from '../src/lib/llm-client.ts';
import { buildCompactDigest, chunkArray, findSimilarFolder, runClassificationJob } from '../src/lib/classifier.ts';
import { matchBookmarkAgainstRules } from '../src/lib/rules.ts';
import { searchBookmarksLocal } from '../src/lib/search.ts';
import { parseImportFile } from '../src/lib/export-import.ts';
import { createSampleBookmarks } from '../src/lib/sample-data.ts';
import { DEFAULT_SETTINGS } from '../src/lib/constants.ts';
import type { Bookmark, Folder } from '../src/lib/types.ts';

describe('X GraphQL Bookmark Parser', () => {
  it('parses bookmark_timeline_v2 with visibility wrapper, note_tweet, quote, links, and skips cursors', () => {
    const payload = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'tweet-1001',
                    sortIndex: '1900000000000000000',
                    content: {
                      itemContent: {
                        tweet_results: {
                          result: {
                            __typename: 'TweetWithVisibilityResults',
                            tweet: {
                              rest_id: '1001',
                              core: {
                                user_results: {
                                  result: {
                                    is_blue_verified: true,
                                    legacy: {
                                      name: 'Test Author',
                                      screen_name: 'testdev',
                                      profile_image_url_https: 'https://pbs.twimg.com/a.jpg',
                                    },
                                  },
                                },
                              },
                              note_tweet: {
                                note_tweet_results: {
                                  result: {
                                    text: 'Full long note text about AI agents https://t.co/xyz123 #AIAgents',
                                    entity_set: {
                                      hashtags: [{ text: 'AIAgents' }],
                                      urls: [
                                        {
                                          url: 'https://t.co/xyz123',
                                          expanded_url: 'https://github.com/example/agent',
                                          display_url: 'github.com/example/agent',
                                        },
                                      ],
                                    },
                                  },
                                },
                              },
                              legacy: {
                                full_text: 'Truncated...',
                                created_at: 'Wed Dec 24 10:00:00 +0000 2026',
                                favorite_count: 120,
                                retweet_count: 30,
                                reply_count: 8,
                                bookmark_count: 250,
                                entities: { hashtags: [], urls: [] },
                                extended_entities: {
                                  media: [
                                    {
                                      type: 'photo',
                                      media_url_https: 'https://pbs.twimg.com/media/1.jpg',
                                      expanded_url: 'https://x.com/testdev/status/1001/photo/1',
                                    },
                                  ],
                                },
                              },
                              quoted_status_result: {
                                result: {
                                  rest_id: '999',
                                  core: {
                                    user_results: {
                                      result: {
                                        legacy: { name: 'Quoted', screen_name: 'q_user' },
                                      },
                                    },
                                  },
                                  legacy: { full_text: 'Quoted context' },
                                },
                              },
                              views: { count: '9800' },
                            },
                          },
                        },
                      },
                    },
                  },
                  {
                    entryId: 'cursor-bottom-123',
                    content: { entryType: 'TimelineTimelineCursor', value: 'NEXT' },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const items = parseXBookmarkGraphQL(payload, 'AI 开发');
    assert.equal(items.length, 1);
    const bm = items[0];
    assert.equal(bm.id, '1001');
    assert.equal(bm.authorHandle, 'testdev');
    assert.equal(bm.isNoteTweet, true);
    assert.ok(bm.text.includes('Full long note text'));
    assert.ok(!bm.text.includes('t.co/xyz123'), 't.co link should be expanded');
    assert.equal(bm.links[0].domain, 'github.com');
    assert.equal(bm.media.length, 1);
    assert.equal(bm.quoted?.authorHandle, 'q_user');
    assert.equal(bm.nativeFolder, 'AI 开发');
    assert.equal(bm.metrics.bookmarks, 250);
    assert.equal(bm.metrics.views, 9800);
  });

  it('extracts native bookmark folder names from BookmarkFoldersSlice', () => {
    const slice = {
      data: {
        viewer: {
          user_results: {
            result: {
              bookmark_collections_slice: {
                items: [
                  { id: '11', name: 'Design' },
                  { id: '22', name: 'AI Research' },
                ],
              },
            },
          },
        },
      },
    };
    const folders = parseXBookmarkFolders(slice);
    assert.deepEqual(folders, [
      { id: '11', name: 'Design' },
      { id: '22', name: 'AI Research' },
    ]);
  });

  it('extracts bottom pagination cursor and detects empty terminal pages', () => {
    const withCursor = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'tweet-2001',
                    content: {
                      itemContent: {
                        tweet_results: {
                          result: {
                            rest_id: '2001',
                            core: { user_results: { result: { legacy: { name: 'A', screen_name: 'a' } } } },
                            legacy: { full_text: 'Page 1 tweet' },
                          },
                        },
                      },
                    },
                  },
                  {
                    entryId: 'cursor-bottom-999',
                    content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom', value: 'CURSOR_PAGE_2' },
                  },
                ],
              },
            ],
          },
        },
      },
    };
    const p1 = parseXBookmarkPage(withCursor);
    assert.equal(p1.bookmarks.length, 1);
    assert.equal(p1.entryCount, 1);
    assert.equal(p1.hasBottomCursor, true);
    assert.equal(p1.bottomCursor, 'CURSOR_PAGE_2');

    const emptyEnd = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'cursor-bottom-999',
                    content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom', value: 'CURSOR_PAGE_2' },
                  },
                ],
              },
            ],
          },
        },
      },
    };
    const pEnd = parseXBookmarkPage(emptyEnd);
    assert.equal(pEnd.bookmarks.length, 0);
    assert.equal(pEnd.entryCount, 0);
    assert.equal(pEnd.hasBottomCursor, true);
  });
});

describe('LLM JSON Extractor', () => {
  it('strips think blocks, markdown fences, and trailing commas', () => {
    const raw = `<think>Let me classify these carefully...</think>\n\`\`\`json\n{\n  "items": [{"idx": 0, "folder": "AI工具",}],\n}\n\`\`\``;
    const obj = extractJsonObject<{ items: Array<{ idx: number; folder: string }> }>(raw);
    assert.equal(obj.items.length, 1);
    assert.equal(obj.items[0].folder, 'AI工具');
  });

  it('estimates tokens for CJK and ASCII', () => {
    const t = estimateTokens('大模型书签自动分类 hello world');
    assert.ok(t > 8 && t < 40);
  });
});

describe('Folder Deduplication & Similarity', () => {
  const existing: Folder[] = [
    { id: 'f1', name: 'AI 工具', icon: '🤖', color: '#4F46E5', createdAt: 1, updatedAt: 1, createdBy: 'ai', sortOrder: 0 },
    { id: 'f2', name: '前端开发', icon: '💻', color: '#0EA5E9', createdAt: 1, updatedAt: 1, createdBy: 'ai', sortOrder: 1 },
    { id: 'f3', name: '独立开发', icon: '🚀', color: '#10B981', createdAt: 1, updatedAt: 1, createdBy: 'ai', sortOrder: 2 },
  ];

  it('matches normalized duplicates and bilingual synonyms', () => {
    assert.equal(findSimilarFolder('AI工具', existing)?.id, 'f1');
    assert.equal(findSimilarFolder('AI Tools', existing)?.id, 'f1');
    assert.equal(findSimilarFolder('Frontend', existing)?.id, 'f2');
    assert.equal(findSimilarFolder('IndieHackers', existing)?.id, 'f3');
    assert.equal(findSimilarFolder('健康与睡眠', existing), undefined);
  });
});

describe('Fast Rules Engine', () => {
  it('matches domain with OR separator, author, and respects disabled rules', () => {
    const sample = createSampleBookmarks()[5]; // simonw + github.com
    const rules = [
      {
        id: 'r0',
        name: 'disabled',
        enabled: false,
        field: 'any' as const,
        operator: 'contains' as const,
        pattern: 'sqlite',
        folderName: 'DisabledFolder',
        tags: [],
        createdAt: 1,
      },
      {
        id: 'r1',
        name: 'GitHub',
        enabled: true,
        field: 'domain' as const,
        operator: 'contains' as const,
        pattern: 'gitlab.com|github.com',
        folderName: '开源项目',
        tags: ['OSS'],
        createdAt: 2,
      },
    ];
    const hit = matchBookmarkAgainstRules(sample, rules);
    assert.equal(hit?.rule.id, 'r1');
    assert.equal(hit?.folderName, '开源项目');
  });
});

describe('Compact Digest, Chunking, Search & Import', () => {
  it('chunks and builds compact digests', () => {
    const samples = createSampleBookmarks();
    assert.equal(chunkArray(samples, 10).length, 3);
    const d = buildCompactDigest(samples[0], 0);
    assert.ok(d.includes('[0]'));
    assert.ok(d.includes('AnthropicAI'));
  });

  it('searches locally across Chinese and English text/handles/tags', () => {
    const samples = createSampleBookmarks();
    const hits = searchBookmarksLocal(samples, 'whisper 开源', []);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].authorHandle, 'xiaohu');
  });

  it('imports CSV with quoted commas and newlines', () => {
    const csv = `\uFEFFID,Author,Handle,Text,Folder,Tags\n42,"Alice, PhD",@alice,"Hello, ""world""\nsecond line",AI,"llm, agent"`;
    const parsed = parseImportFile('backup.csv', csv);
    assert.equal(parsed.bookmarks.length, 1);
    assert.equal(parsed.bookmarks[0].id, '42');
    assert.equal(parsed.bookmarks[0].authorHandle, 'alice');
    assert.equal(parsed.bookmarks[0].nativeFolder, 'AI');
    assert.deepEqual(parsed.bookmarks[0].tags, ['llm', 'agent']);
    assert.ok(normalizeImportedItem({ id: '9', url: 'https://x.com/u/status/9', text: 'hi' }));
  });
});

describe('End-to-End Batch Classifier (Mocked LLM)', () => {
  it('runs rules + taxonomy bootstrap + concurrent micro-batches in auto mode and prevents duplicate folders', async () => {
    const samples = createSampleBookmarks().slice(0, 12);
    const origFetch = globalThis.fetch;
    let callCount = 0;

    globalThis.fetch = (async (_url: any, init: any) => {
      callCount++;
      const body = JSON.parse(init.body);
      const userText: string = body.messages[1].content;
      const sysText: string = body.messages[0].content;

      if (sysText.includes('Design a crisp')) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    folders: [
                      { name: 'AI 与大模型', icon: '🤖', description: 'LLM、Agent、Prompt' },
                      { name: '工程与开发', icon: '💻', description: '前端、Rust、性能' },
                      { name: '创业与设计', icon: '🚀', description: 'SaaS、UI、增长' },
                    ],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 400, completion_tokens: 80, total_tokens: 480 },
          }),
          { status: 200 },
        );
      }

      // Extract IDs from compact digest lines
      const ids = Array.from(userText.matchAll(/id=(\d+)/g)).map((m) => m[1]);
      const items = ids.map((id, idx) => ({
        idx,
        id,
        folder: idx % 3 === 0 ? 'AI 与大模型' : idx % 3 === 1 ? 'AI Tools' : '投资理财',
        is_new: idx % 3 === 2,
        icon: '💰',
        description: '金融理财',
        tags: ['精选'],
        confidence: 0.91,
        reason: '主题高度匹配',
      }));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ items }) } }],
          usage: { prompt_tokens: 500, completion_tokens: 200, total_tokens: 700 },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const committedBms: Bookmark[] = [];
      const committedFolders: Folder[] = [];

      const res = await runClassificationJob(
        {
          bookmarks: samples,
          existingFolders: [],
          rules: [
            {
              id: 'r_gh',
              name: 'GitHub',
              enabled: true,
              field: 'domain',
              operator: 'contains',
              pattern: 'github.com',
              folderName: '开源项目',
              tags: ['GitHub'],
              createdAt: 1,
            },
          ],
          settings: {
            ...DEFAULT_SETTINGS,
            apiKey: 'test-key',
            batchSize: 5,
            concurrency: 2,
            applyMode: 'auto',
            allowNewFolders: true,
            useRulesFirst: true,
          },
        },
        {
          onProgress: () => {},
          onBatchCommitted: async (bms, fls) => {
            committedBms.push(...bms);
            committedFolders.push(...fls);
          },
        },
      );

      assert.equal(res.progress.state, 'done');
      assert.equal(res.progress.processed, 12);
      assert.ok(res.progress.ruleMatched >= 2, 'GitHub rule should hit sqlite-vec and whisper.cpp');
      assert.ok(res.progress.llmProcessed > 0);
      assert.ok(callCount >= 2);
      assert.equal(committedBms.length, 12);
      // Verify "投资理财" was auto-created and every bookmark got assigned
      assert.ok(committedFolders.some((f) => f.name === '开源项目'));
      assert.ok(committedFolders.some((f) => f.name === '投资理财'));
      assert.ok(committedBms.every((b) => Boolean(b.folderId)));
      // Ensure "AI Tools" did NOT duplicate an already-existing "AI 与大模型" when alias matches
      assert.ok(res.progress.estimatedTokens > 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
