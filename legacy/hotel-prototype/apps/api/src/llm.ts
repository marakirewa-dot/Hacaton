import { extractByRules, verifyModelExtraction } from "@hacaton/eval";
import type { Preset } from "@hacaton/eval";
import type {
  ExtractionOrigin, FallbackReason, LiveSource, NormalizedOffer,
} from "../../../contracts/v1/types.js";
import type { LlmSettings } from "./config.js";
import { createGigaChat, createYandex } from "./providers.js";
import type { Provider } from "./providers.js";
import { ModelQuota } from "./quota.js";
import type { QuotaStore } from "./quota.js";
import { schemas } from "./schemas.js";

export type ExtractionResult = ExtractionOrigin & { offers: NormalizedOffer[] };

export interface ExtractorOptions {
  now?: () => number;
  totalTimeoutMs?: number;
  primaryTimeoutMs?: number;
  quotaStore?: QuotaStore;
}

export function createExtractor(settings: LlmSettings, options: ExtractorOptions = {}) {
  const now = options.now ?? Date.now;
  const primary = !settings.disabled && settings.yandex ? createYandex(settings.yandex) : undefined;
  const backup = !settings.disabled && settings.gigachat ? createGigaChat(settings.gigachat, now) : undefined;
  const quota = options.quotaStore ?? new ModelQuota(settings.quota, now);
  const totalTimeout = options.totalTimeoutMs ?? 7_000;
  const primaryTimeout = options.primaryTimeoutMs ?? 4_000;

  return async function extract(preset: Preset, session: string): Promise<ExtractionResult> {
    const rules = (reason: FallbackReason): ExtractionResult =>
      ({ source: "rules", fallbackReason: reason, offers: extractByRules(preset) });
    if (!primary && !backup) return rules("offline");
    const release = await quota.take(session);
    if (!release) return rules("quota");
    const deadline = AbortSignal.timeout(totalTimeout);
    const messages: Parameters<Provider>[0] = [
      {
        role: "system",
        content: "Извлеки два КП по схеме JSON. Для каждого значения укажи точный фрагмент строки и её ID по условию. "
          + "Используй только данные из строк. При отсутствии значения используй null или unknown и пустые основания по отсутствующему условию.",
      },
      { role: "user", content: JSON.stringify({ requestedSku: preset.requestedSku, requestedUnits: preset.requestedUnits, sources: preset.sources }) },
    ];
    const verified = (source: LiveSource, output: unknown): ExtractionResult => {
      if (!schemas.modelExtraction(output)) return rules("invalid_output");
      const offers = verifyModelExtraction(output, preset);
      return offers ? { source, fallbackReason: null, offers } : rules("invalid_output");
    };

    try {
      let lastFailure: FallbackReason = "provider_error";
      if (primary) {
        const primarySignal = AbortSignal.any([deadline, AbortSignal.timeout(primaryTimeout)]);
        const response = await primary(messages, primarySignal);
        if (response.ok) return verified("yandexgpt", response.value);
        if (!response.retryable) return rules(response.reason);
        lastFailure = response.reason;
      }
      if (backup && !deadline.aborted) {
        const response = await backup(messages, deadline);
        return response.ok ? verified("gigachat", response.value) : rules(response.reason);
      }
      return rules(deadline.aborted ? "timeout" : lastFailure);
    } finally {
      try {
        await release();
      } catch {
        // A quota cleanup failure must not replace the extraction result.
      }
    }
  };
}
