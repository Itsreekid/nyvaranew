/**
 * Provider-neutral AI interface. The engine (prompts, memory, product tools,
 * business rules) only depends on these types. Adding OpenAI, Claude,
 * OpenRouter… later means writing one adapter that implements `AiProvider`.
 */

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; base64: string };

export interface ChatTurn {
  role: 'user' | 'assistant';
  parts: ContentPart[];
}

/** JSON-schema subset understood by every adapter (object/array/string/number/integer/boolean, enum, nullable). */
export interface JsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  nullable?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface GenerateRequest {
  model: string;
  system?: string;
  turns: ChatTurn[];
  /** Ask for a JSON object. The adapter maps this to the provider's native JSON mode. */
  json?: { schema?: JsonSchema };
  tools?: ToolDefinition[];
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  /** 'default' leaves the provider default. 'off' disables optional reasoning when supported. */
  reasoning?: 'default' | 'off' | 'low';
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number; // includes reasoning tokens when the provider bills them as output
  totalTokens: number;
  cachedTokens?: number;
}

export interface GenerateResult {
  text: string;
  /** Parsed JSON when `json` was requested and parsing succeeded. */
  json?: unknown;
  toolCalls: { name: string; args: Record<string, unknown> }[];
  usage: TokenUsage;
  model: string;
  finishReason?: string;
  latencyMs: number;
}

export type ProviderErrorKind =
  | 'quota'        // free-tier / plan quota exhausted (e.g. HTTP 429 RESOURCE_EXHAUSTED)
  | 'rate_limit'   // transient per-minute limit
  | 'auth'         // missing/invalid key
  | 'bad_request'  // invalid model/params
  | 'safety'       // blocked by provider safety filters
  | 'server'       // 5xx
  | 'timeout'
  | 'network'
  | 'parse'        // response not usable
  | 'not_configured';

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly status?: number;
  readonly retryAfterSeconds?: number;
  constructor(kind: ProviderErrorKind, message: string, status?: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
  get retryable() {
    return this.kind === 'rate_limit' || this.kind === 'server' || this.kind === 'timeout' || this.kind === 'network';
  }
}

export interface AiProvider {
  readonly id: string;
  generate(request: GenerateRequest): Promise<GenerateResult>;
  listModels?(): Promise<{ id: string; label?: string; multimodal?: boolean }[]>;
}
