import type { LLMSettings } from './types.ts';

export interface LLMCallResult {
  rawText: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

/**
 * Tolerantly extracts the first valid JSON object from an LLM response.
 * Strips `<think>...</think>` blocks (DeepSeek-R1/Qwen3), markdown code fences,
 * and trailing commas.
 */
export function extractJsonObject<T = any>(raw: string): T {
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  // Strip markdown ```json ... ``` fences
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Try direct parse first
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // continue
  }

  // Locate outermost balanced JSON object
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    let slice = cleaned.slice(start, end + 1);
    // Remove trailing commas before } or ]
    slice = slice.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(slice) as T;
    } catch {
      // Fall back to removing control characters
      const sanitized = slice.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
      return JSON.parse(sanitized) as T;
    }
  }

  throw new Error(`大模型未返回有效的 JSON 格式，原始片段：${raw.slice(0, 180)}`);
}

export function estimateTokens(text: string): number {
  // Fast heuristic: CJK ~1.2 tokens/char, ASCII ~0.28 tokens/char
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0x2e80) cjk++;
  }
  const ascii = text.length - cjk;
  return Math.ceil(cjk * 1.15 + ascii * 0.28);
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: { retries?: number; signal?: AbortSignal },
): Promise<Response> {
  const retries = options?.retries ?? 3;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException('已取消', 'AbortError');
    }
    try {
      const res = await fetch(url, { ...init, signal: options?.signal });
      if (res.ok) return res;

      const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
      const errText = await res.text().catch(() => '');
      const error = new Error(
        `API 请求失败 (${res.status}): ${errText.slice(0, 260) || res.statusText}`,
      );
      (error as any).status = res.status;
      if (!retryable || attempt === retries) {
        throw error;
      }
      lastError = error;
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      lastError = err;
      if (attempt === retries) throw err;
    }
    const baseDelay = Math.min(8000, 600 * Math.pow(2, attempt));
    const jitter = Math.random() * 350;
    await sleep(baseDelay + jitter, options?.signal);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => {
        clearTimeout(t);
        reject(new DOMException('已取消', 'AbortError'));
      };
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }
  });
}

export async function callLLM(
  settings: LLMSettings,
  prompt: { system: string; user: string; expectJson?: boolean; maxTokens?: number },
  options?: { signal?: AbortSignal; retries?: number },
): Promise<LLMCallResult> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) throw new Error('请先在设置中填写 API Base URL');
  if (!settings.model.trim()) throw new Error('请先在设置中填写模型名称');

  const expectJson = prompt.expectJson !== false;
  const maxTokens = prompt.maxTokens ?? 4096;
  const t0 = performance.now();

  if (settings.protocol === 'gemini-native') {
    const endpoint = `${baseUrl}/models/${encodeURIComponent(settings.model.trim())}:generateContent?key=${encodeURIComponent(settings.apiKey.trim())}`;
    const body: Record<string, any> = {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
      generationConfig: {
        temperature: settings.temperature,
        maxOutputTokens: maxTokens,
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    };
    const res = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      options,
    );
    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p.text || '')
        .join('') || '';
    const u = data?.usageMetadata;
    return {
      rawText,
      latencyMs: Math.round(performance.now() - t0),
      usage: u
        ? {
            promptTokens: Number(u.promptTokenCount || 0),
            completionTokens: Number(u.candidatesTokenCount || 0),
            totalTokens: Number(u.totalTokenCount || 0),
          }
        : undefined,
    };
  }

  if (settings.protocol === 'anthropic-native') {
    const endpoint = baseUrl.endsWith('/messages') ? baseUrl : `${baseUrl}/messages`;
    const body = {
      model: settings.model.trim(),
      max_tokens: maxTokens,
      temperature: settings.temperature,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
    };
    const res = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': settings.apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
      },
      options,
    );
    const data = await res.json();
    const rawText = Array.isArray(data?.content)
      ? data.content.map((c: any) => c?.text || '').join('')
      : '';
    const u = data?.usage;
    return {
      rawText,
      latencyMs: Math.round(performance.now() - t0),
      usage: u
        ? {
            promptTokens: Number(u.input_tokens || 0),
            completionTokens: Number(u.output_tokens || 0),
            totalTokens: Number(u.input_tokens || 0) + Number(u.output_tokens || 0),
          }
        : undefined,
    };
  }

  // Default: OpenAI-compatible Chat Completions (DeepSeek, OpenAI, SiliconFlow, Groq, OpenRouter, Zhipu, Ollama, Custom)
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }

  const baseBody: Record<string, any> = {
    model: settings.model.trim(),
    temperature: settings.temperature,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
  };

  let res: Response;
  if (expectJson) {
    try {
      res = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...baseBody, response_format: { type: 'json_object' } }),
        },
        options,
      );
    } catch (err: any) {
      // Retry once without response_format if the provider rejects it (400/422)
      if (err?.status === 400 || err?.status === 422) {
        res = await fetchWithRetry(
          endpoint,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(baseBody),
          },
          options,
        );
      } else {
        throw err;
      }
    }
  } else {
    res = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(baseBody),
      },
      options,
    );
  }

  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content || '';
  const u = data?.usage;
  return {
    rawText,
    latencyMs: Math.round(performance.now() - t0),
    usage: u
      ? {
          promptTokens: Number(u.prompt_tokens || 0),
          completionTokens: Number(u.completion_tokens || 0),
          totalTokens: Number(u.total_tokens || 0),
        }
      : undefined,
  };
}

export async function testLLMConnection(
  settings: LLMSettings,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  try {
    const res = await callLLM(
      settings,
      {
        system: 'You are a connectivity probe. Reply strictly with JSON: {"ok":true,"echo":"pong"}',
        user: 'ping',
        expectJson: true,
        maxTokens: 64,
      },
      { retries: 0 },
    );
    const parsed = extractJsonObject<{ ok?: boolean }>(res.rawText);
    if (parsed && typeof parsed === 'object') {
      return {
        ok: true,
        latencyMs: res.latencyMs,
        message: `连接成功 · 延迟 ${res.latencyMs}ms · JSON 结构化输出正常`,
      };
    }
    return {
      ok: true,
      latencyMs: res.latencyMs,
      message: `连接成功 · 延迟 ${res.latencyMs}ms`,
    };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: 0,
      message: err?.message || String(err),
    };
  }
}
