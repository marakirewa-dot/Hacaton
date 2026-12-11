import type { QuotaOptions } from "./quota.js";

export interface YandexSettings {
  url: string;
  apiKey: string;
  folderId: string;
}

export interface GigaChatSettings {
  url: string;
  tokenUrl: string;
  authKey: string;
  scope: string;
  model: string;
}

export interface LlmSettings {
  disabled: boolean;
  quota: QuotaOptions;
  yandex?: YandexSettings;
  gigachat?: GigaChatSettings;
}

function readLimit(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${key}`);
  return value;
}

export function readLlmSettings(env: NodeJS.ProcessEnv = process.env): LlmSettings {
  const settings: LlmSettings = {
    disabled: env.LLM_DISABLED === "1",
    quota: {
      sessionLimit: readLimit(env, "LLM_SESSION_LIMIT", 12),
      instanceLimit: readLimit(env, "LLM_INSTANCE_LIMIT", 120),
      concurrency: readLimit(env, "LLM_MAX_CONCURRENCY", 4),
    },
  };
  if (env.YANDEX_API_KEY && env.YANDEX_FOLDER_ID) {
    settings.yandex = {
      apiKey: env.YANDEX_API_KEY,
      folderId: env.YANDEX_FOLDER_ID,
      url: env.YANDEXGPT_URL ?? "https://ai.api.cloud.yandex.net/v1/chat/completions",
    };
  }
  if (env.GIGACHAT_AUTH_KEY) {
    settings.gigachat = {
      authKey: env.GIGACHAT_AUTH_KEY,
      url: env.GIGACHAT_URL ?? "https://api.giga.chat/v1/chat/completions",
      tokenUrl: env.GIGACHAT_TOKEN_URL ?? "https://ngw.devices.sberbank.ru:9443/api/v2/oauth",
      scope: env.GIGACHAT_SCOPE ?? "GIGACHAT_API_PERS",
      model: env.GIGACHAT_MODEL ?? "GigaChat-2-Max",
    };
  }
  return settings;
}
