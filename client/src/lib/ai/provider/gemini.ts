/**
 * Gemini adapter (REST, no SDK), the only provider implemented for now.
 * The key is passed in by the registry (./index.ts): the Sales Agent's dedicated
 * AI_SALES_GEMINI_API_KEY. This file never reads process.env keys itself, so it
 * cannot pick up the product-analysis GEMINI_API_KEY by accident.
 * The key travels only in the `x-goog-api-key` header (never in URLs or logs).
 * AI_SALES_GEMINI_API_BASE_URL can point to a local mock in tests.
 */
import {
  ProviderError, type AiProvider, type ChatTurn, type GenerateRequest, type GenerateResult, type JsonSchema,
} from './types';

const DEFAULT_BASE = 'https://generativelanguage.googleapis.com';

function toGeminiSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type.toUpperCase() };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.enum;
  if (schema.nullable) out.nullable = true;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
  }
  if (schema.required) out.required = schema.required;
  return out;
}

function toContents(turns: ChatTurn[]) {
  return turns.map(turn => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: turn.parts.map(part => part.type === 'text'
      ? { text: part.text }
      : { inlineData: { mimeType: part.mimeType, data: part.base64 } }),
  }));
}

function parseRetryDelay(body: unknown): number | undefined {
  const details = (body as { error?: { details?: { '@type'?: string; retryDelay?: string }[] } })?.error?.details ?? [];
  const retry = details.find(d => d['@type']?.includes('RetryInfo'))?.retryDelay;
  const seconds = retry ? parseFloat(retry) : NaN;
  return Number.isFinite(seconds) ? Math.ceil(seconds) : undefined;
}

function classify(status: number, body: unknown): ProviderError {
  const err = (body as { error?: { status?: string; message?: string } })?.error;
  const message = (err?.message ?? `HTTP ${status}`).slice(0, 300);
  if (status === 429) {
    const perDay = /per.?day|daily|quota/i.test(message);
    return new ProviderError(perDay ? 'quota' : 'rate_limit', message, status, parseRetryDelay(body));
  }
  if (status === 401 || status === 403) return new ProviderError('auth', message, status);
  if (status === 400 || status === 404) return new ProviderError('bad_request', message, status);
  if (status >= 500) return new ProviderError('server', message, status);
  return new ProviderError('bad_request', message, status);
}

export function createGeminiProvider(options: { apiKey?: string; baseUrl?: string } = {}): AiProvider {
  const apiKey = options.apiKey ?? '';
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '');

  async function call(path: string, init: RequestInit, timeoutMs: number) {
    if (!apiKey) throw new ProviderError('not_configured', 'AI_SALES_GEMINI_API_KEY is not set');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name = (error as Error).name;
      throw new ProviderError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network', (error as Error).message);
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const error = classify(response.status, body);
      // Defense in depth: provider error texts are stored in usage logs, so never let them carry the key.
      error.message = error.message.split(apiKey).join('[redacted]');
      throw error;
    }
    return body;
  }

  return {
    id: 'gemini',

    async generate(request: GenerateRequest): Promise<GenerateResult> {
      const started = Date.now();
      const generationConfig: Record<string, unknown> = {};
      if (request.temperature !== undefined) generationConfig.temperature = request.temperature;
      if (request.maxOutputTokens) generationConfig.maxOutputTokens = request.maxOutputTokens;
      if (request.json) {
        generationConfig.responseMimeType = 'application/json';
        if (request.json.schema) generationConfig.responseSchema = toGeminiSchema(request.json.schema);
      }
      // Gemini 3.x rejects thinkingBudget 0 ("invalid argument"): its lowest setting is thinkingLevel "low".
      if (request.reasoning === 'off') generationConfig.thinkingConfig = /gemini-[3-9]/.test(request.model) ? { thinkingLevel: 'low' } : { thinkingBudget: 0 };
      if (request.reasoning === 'low') generationConfig.thinkingConfig = { thinkingLevel: 'low' };

      const body: Record<string, unknown> = { contents: toContents(request.turns), generationConfig };
      if (request.system) body.systemInstruction = { parts: [{ text: request.system }] };
      if (request.tools?.length) {
        body.tools = [{ functionDeclarations: request.tools.map(t => ({
          name: t.name, description: t.description, parameters: toGeminiSchema(t.parameters),
        })) }];
      }

      const data = await call(`/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
        { method: 'POST', body: JSON.stringify(body) }, request.timeoutMs ?? 30_000);

      const candidate = data?.candidates?.[0];
      const finishReason: string | undefined = candidate?.finishReason;
      if (!candidate && data?.promptFeedback?.blockReason) {
        throw new ProviderError('safety', `Prompt blocked: ${data.promptFeedback.blockReason}`);
      }
      if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
        throw new ProviderError('safety', `Response blocked: ${finishReason}`);
      }
      const parts: { text?: string; thought?: boolean; functionCall?: { name: string; args?: Record<string, unknown> } }[] =
        candidate?.content?.parts ?? [];
      const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
      const toolCalls = parts.filter(p => p.functionCall).map(p => ({ name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
      const meta = data?.usageMetadata ?? {};
      const outputTokens = (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0);
      const result: GenerateResult = {
        text,
        toolCalls,
        model: data?.modelVersion ?? request.model,
        finishReason,
        latencyMs: Date.now() - started,
        usage: {
          inputTokens: meta.promptTokenCount ?? 0,
          outputTokens,
          totalTokens: meta.totalTokenCount ?? (meta.promptTokenCount ?? 0) + outputTokens,
          cachedTokens: meta.cachedContentTokenCount ?? 0,
        },
      };
      if (request.json) {
        try {
          result.json = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
        } catch {
          throw Object.assign(new ProviderError('parse', 'Model did not return valid JSON'), { partial: result });
        }
      }
      return result;
    },

    async listModels() {
      const data = await call('/v1beta/models?pageSize=200', { method: 'GET' }, 15_000);
      return (data?.models ?? [])
        .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: { name: string; displayName?: string }) => ({
          id: m.name.replace(/^models\//, ''), label: m.displayName,
          multimodal: /gemini/i.test(m.name),
        }));
    },
  };
}
