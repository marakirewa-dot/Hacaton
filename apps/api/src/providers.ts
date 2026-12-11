import { randomUUID } from "node:crypto";
import type { FallbackReason } from "../../../contracts/v1/types.js";
import type { GigaChatSettings, YandexSettings } from "./config.js";
import { providerSchema } from "./schemas.js";

interface Message {
  role: "system" | "user";
  content: string;
}

type Failure = { ok: false; reason: Exclude<FallbackReason, "offline">; retryable: boolean; status: number | null };
type Result<T> = { ok: true; value: T } | Failure;
export type Provider = (messages: Message[], signal: AbortSignal) => Promise<Result<unknown>>;

const tokenLifetimeMs = 30 * 60_000;
const renewBeforeMs = 30_000;
const oauthTimeoutMs = 7_000;

function failure(reason: Failure["reason"], retryable = false, status: number | null = null): Failure {
  return { ok: false, reason, retryable, status };
}

function httpsOrLoopback(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url;
  throw new Error("Provider endpoints require HTTPS outside loopback");
}

async function postJson(
  url: URL, headers: Record<string, string>, body: string, signal: AbortSignal,
): Promise<Result<unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers, body, signal, redirect: "error" });
  } catch {
    return signal.aborted ? failure("timeout", true) : failure("provider_error", true);
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    if (response.status === 429) return failure("quota");
    return failure("provider_error", response.status >= 500, response.status);
  }
  try {
    return { ok: true, value: await response.json() as unknown };
  } catch {
    return signal.aborted ? failure("timeout", true) : failure("invalid_output");
  }
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function choiceContent(output: Result<unknown>): Result<unknown> {
  if (!output.ok) return output;
  const choices = object(output.value)?.choices;
  const first = Array.isArray(choices) ? object(choices[0]) : null;
  const content = object(first?.message)?.content;
  if (typeof content !== "string") return failure("invalid_output");
  try {
    return { ok: true, value: JSON.parse(content) as unknown };
  } catch {
    return failure("invalid_output");
  }
}

export function createYandex(settings: YandexSettings): Provider {
  const url = httpsOrLoopback(settings.url);
  return async (messages, signal) => choiceContent(await postJson(url, {
    "Content-Type": "application/json",
    "Authorization": `Api-Key ${settings.apiKey}`,
    "OpenAI-Project": settings.folderId,
  }, JSON.stringify({
    model: `gpt://${settings.folderId}/yandexgpt-5.1`,
    messages,
    temperature: 0,
    max_tokens: 1400,
    response_format: { type: "json_schema", json_schema: { name: "quote_extraction", schema: providerSchema } },
  }), signal));
}

interface Token {
  accessToken: string;
  expiresAt: number;
}

function waitForToken(work: Promise<Result<Token>>, signal: AbortSignal): Promise<Result<Token>> {
  if (signal.aborted) return Promise.resolve(failure("timeout", true));
  return new Promise((resolve) => {
    const abort = () => resolve(failure("timeout", true));
    signal.addEventListener("abort", abort, { once: true });
    void work.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    });
  });
}

export function createGigaChat(settings: GigaChatSettings, now: () => number): Provider {
  const url = httpsOrLoopback(settings.url);
  const tokenUrl = httpsOrLoopback(settings.tokenUrl);
  let cached: Token | undefined;
  let refreshing: Promise<Result<Token>> | undefined;

  async function obtainToken(signal: AbortSignal): Promise<Result<Token>> {
    const started = now();
    const response = await postJson(tokenUrl, {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
      "Authorization": `Basic ${settings.authKey}`,
      "RqUID": randomUUID(),
    }, new URLSearchParams({ scope: settings.scope }).toString(), signal);
    if (!response.ok) return response;
    const tokenBody = object(response.value);
    const token = tokenBody?.access_token;
    if (typeof token !== "string" || token.length === 0) return failure("invalid_output");
    const upstreamExpiry = tokenBody?.expires_at;
    const limit = started + tokenLifetimeMs;
    const expiresAt = typeof upstreamExpiry === "number" && Number.isFinite(upstreamExpiry)
      ? Math.min(limit, upstreamExpiry < 10_000_000_000 ? upstreamExpiry * 1000 : upstreamExpiry)
      : limit;
    if (expiresAt <= now()) return failure("provider_error");
    return { ok: true, value: { accessToken: token, expiresAt } };
  }

  function accessToken(signal: AbortSignal): Promise<Result<Token>> {
    if (signal.aborted) return Promise.resolve(failure("timeout", true));
    if (cached && cached.expiresAt - renewBeforeMs > now()) return Promise.resolve({ ok: true, value: cached });
    refreshing ??= obtainToken(AbortSignal.timeout(oauthTimeoutMs)).then((result) => {
      if (result.ok) cached = result.value;
      refreshing = undefined;
      return result;
    });
    return waitForToken(refreshing, signal);
  }

  return async (messages, signal) => {
    const token = await accessToken(signal);
    if (!token.ok) return token;
    const result = await postJson(url, {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token.value.accessToken}`,
    }, JSON.stringify({
      model: settings.model,
      messages,
      temperature: 0,
      max_tokens: 1400,
      response_format: { type: "json_schema", schema: providerSchema, strict: true },
    }), signal);
    if (!result.ok && result.status === 401 && cached === token.value) cached = undefined;
    return choiceContent(result);
  };
}
