import type {
  Condition, EvidenceByCondition, NormalizedOffer, QuoteFields, QuoteFlag, SourceLine, VatMode,
} from "../../../contracts/v1/types.js";
import type { ModelExtraction, ModelQuote, Preset } from "./contracts.js";
import { grossCharge } from "./money.js";

const fieldsByCondition = {
  sku: ["sku"],
  pack: ["unit", "unitsPerPack", "quotedPriceKop"],
  vat: ["vatMode", "vatRateBps"],
  delivery: ["deliveryPriceKop", "deliveryVatMode", "deliveryVatRateBps"],
} as const satisfies Record<Condition, readonly (keyof QuoteFields)[]>;

const conditions = Object.keys(fieldsByCondition) as Condition[];

function emptyEvidence<T>(): EvidenceByCondition<T> {
  return { sku: [], pack: [], vat: [], delivery: [] };
}

function normalizedText(text: string): string {
  return text.normalize("NFKC").replace(/[‐‑‒–—−]/g, "-").replace(/\s+/gu, " ").trim();
}

function normalizedSku(sku: string): string {
  return normalizedText(sku).toUpperCase();
}

export function containsSkuToken(text: string, sku: string): boolean {
  const tokens: string[] = normalizedSku(text).match(/[\p{L}\p{N}_-]+/gu) ?? [];
  return tokens.includes(normalizedSku(sku));
}

function containsUnclippedSkuQuote(line: string, quote: string, sku: string | null): boolean {
  const startsWithTokenCharacter = /^[\p{L}\p{N}_-]/u;
  const endsWithTokenCharacter = /[\p{L}\p{N}_-]$/u;
  const target = sku === null ? null : normalizedSku(sku);
  const tokens = target === null ? [] : Array.from(quote.matchAll(/[\p{L}\p{N}_-]+/gu))
    .filter(([token]) => normalizedSku(token) === target);
  const startsWithToken = startsWithTokenCharacter.test(quote);
  const endsWithToken = endsWithTokenCharacter.test(quote);
  for (let start = line.indexOf(quote); start !== -1; start = line.indexOf(quote, start + 1)) {
    if (tokens.length > 0) {
      const bounded = tokens.every((token) => {
        const offset = start + token.index;
        return !endsWithTokenCharacter.test(line.slice(0, offset))
          && !startsWithTokenCharacter.test(line.slice(offset + token[0].length));
      });
      if (bounded) return true;
    } else if ((!startsWithToken || !endsWithTokenCharacter.test(line.slice(0, start)))
      && (!endsWithToken || !startsWithTokenCharacter.test(line.slice(start + quote.length)))) {
      return true;
    }
  }
  return false;
}

function quotedPrices(text: string): number[] {
  return Array.from(text.matchAll(/(\d(?:[\d \t\u00a0\u202f]*\d)?(?:[.,]\d{1,2})?)[ \t]*₽/gu), (match) => {
    const [whole, fraction = ""] = match[1]!.replace(/\s/gu, "").split(/[.,]/u);
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  });
}

function basisPoints(rate: RegExpMatchArray): number {
  return Number(rate[1]) * 100 + Number((rate[2] ?? "").padEnd(2, "0"));
}

const explicitVatExemption = /НДС(?:\s*[:-]\s*|\s+)(?:(?:(?:дополнительно|сверх)\s+)?не\s+начисляется|не\s+облагается)|не\s+облагается\s+НДС|освобожд[её]н\p{L}*\s+от\s+(?:уплаты\s+)?НДС/iu;

function vatTerms(text: string, quotedRateBps?: number): { mode: VatMode; rateBps: number | null } {
  const rate = /НДС(?:\s*[:-]\s*|\s+)(\d{1,3})(?:[.,](\d{1,2}))?[ \t]*%/iu.exec(text);
  const rateBps = quotedRateBps ?? (rate ? basisPoints(rate) : null);
  if (rateBps === null && explicitVatExemption.test(text)) {
    return { mode: "exempt", rateBps };
  }
  if (/сверх|дополнительно/iu.test(text)) return { mode: "excluded", rateBps };
  if (/включ[её]н|с НДС/iu.test(text)) return { mode: "included", rateBps };
  if (rateBps !== null) return { mode: "unknown", rateBps };
  if (/без НДС/iu.test(text)) return { mode: "exempt", rateBps: null };
  return { mode: "unknown", rateBps: null };
}

function readQuote(id: string, lines: SourceLine[]): QuoteFields {
  const textFor = (condition: Condition) => lines
    .filter((line) => line.conditions.includes(condition))
    // Keep the SKU separator before NFKC expands the numero sign to letters.
    .map((line) => normalizedText(condition === "sku" ? line.text.replace(/№/gu, ":") : line.text))
    .join("\n");
  const skuText = textFor("sku");
  const proposals = skuText.matchAll(/(?<![\p{L}\p{N}_-])(не\s+)?предлагаем\s+(?:только\s+)?(?:артикул(?:\s*[:№]\s*|\s+|(?=[«„“"'])))?[«„“"']?\s*([\p{L}\p{N}_-]+)[»“”"']?/giu);
  const proposedSku = Array.from(proposals, ([, negation, token]) => negation ? undefined : token)
    .find((token) => token !== undefined && !/[а-яё]/u.test(token) && /\p{L}/u.test(token) && /\p{N}/u.test(token));
  const sku = proposedSku ?? /артикул\s*[:№]?\s*([\p{L}\p{N}_-]+)/iu.exec(skuText)?.[1];
  const packText = textFor("pack");
  const packSize = /за\s+упаковку\s+из\s+(\d+)\s*шт/iu.exec(packText)?.[1];
  const unit = packSize ? "pack" : /за\s+штуку/iu.test(packText) ? "item" : null;
  const vat = vatTerms(textFor("vat"));
  const deliveryText = textFor("delivery");
  const includedDelivery = /доставка (?:включ[её]на в цену|бесплатная)/iu.test(deliveryText);
  const deliveryVat = includedDelivery ? { mode: "included" as const, rateBps: null } : vatTerms(deliveryText);
  return {
    id,
    sku: sku ? normalizedSku(sku) : null,
    unit,
    unitsPerPack: packSize ? Number(packSize) : unit === "item" ? 1 : null,
    quotedPriceKop: quotedPrices(packText)[0] ?? null,
    vatMode: vat.mode,
    vatRateBps: vat.rateBps,
    deliveryPriceKop: includedDelivery ? 0 : quotedPrices(deliveryText)[0] ?? null,
    deliveryVatMode: deliveryVat.mode,
    deliveryVatRateBps: deliveryVat.rateBps,
  };
}

function offerSourceId(line: SourceLine): string {
  return line.id.slice(0, line.id.indexOf(":"));
}

function offerIds(preset: Preset): string[] {
  return [...new Set(preset.sources.map(offerSourceId))];
}

function supportedBy(condition: Condition, fields: QuoteFields): boolean {
  return fieldsByCondition[condition].some((field) => fields[field] !== null && fields[field] !== "unknown");
}

function equalFields(condition: Condition, left: QuoteFields, right: QuoteFields): boolean {
  if (condition === "sku" && left.sku !== null && right.sku !== null) {
    return normalizedSku(left.sku) === normalizedSku(right.sku);
  }
  return fieldsByCondition[condition].every((field) => left[field] === right[field]);
}

function quotedTermsMatch(condition: Exclude<Condition, "sku">, text: string, candidate: QuoteFields): boolean {
  if (condition === "pack") {
    const prices = quotedPrices(text);
    const quantities = Array.from(text.matchAll(/(\d+)[ \t]*шт\.?(?!\p{L})/giu), (match) => Number(match[1]));
    const unit = /упаковк/iu.test(text) ? "pack" : /за штуку/iu.test(text) ? "item" : null;
    return (prices.length > 0 || quantities.length > 0 || unit !== null)
      && prices.every((price) => price === candidate.quotedPriceKop)
      && quantities.every((quantity) => quantity === candidate.unitsPerPack)
      && (unit === null || unit === candidate.unit);
  }

  const rates = Array.from(text.matchAll(/(\d+)(?:[.,](\d{1,2}))?[ \t]*%/gu), basisPoints);
  const tax = vatTerms(text, rates[0]);
  const mode = condition === "vat" ? candidate.vatMode : candidate.deliveryVatMode;
  const expectedRate = condition === "vat" ? candidate.vatRateBps : candidate.deliveryVatRateBps;
  const hasTax = tax.mode !== "unknown" || rates.length > 0;
  const matchesTax = (tax.mode === "unknown" || tax.mode === mode) && rates.every((rate) => rate === expectedRate);
  if (condition === "vat") return hasTax && matchesTax;

  const prices = quotedPrices(text);
  const included = /доставка (?:включ[её]на|бесплатная)(?!\p{L})/iu.test(text);
  return (hasTax || prices.length > 0 || included)
    && matchesTax
    && prices.every((price) => price === candidate.deliveryPriceKop)
    && (!included || (candidate.deliveryPriceKop === 0 && mode === "included"));
}

export function normalizeOffer(
  quote: QuoteFields,
  requestedSku: string,
  requestedUnits: number,
  evidenceByCondition: EvidenceByCondition<string> = emptyEvidence(),
): NormalizedOffer {
  const unitsPerPack = quote.unit === "item" ? 1 : quote.unitsPerPack;
  const packCount = quote.unit !== null && unitsPerPack !== null && unitsPerPack > 0
    ? Math.ceil(requestedUnits / unitsPerPack)
    : null;
  const purchaseUnits = packCount !== null && unitsPerPack !== null ? packCount * unitsPerPack : null;
  const goodsBase = packCount !== null && quote.quotedPriceKop !== null ? packCount * quote.quotedPriceKop : null;
  const goodsGross = grossCharge(goodsBase, quote.vatMode, quote.vatRateBps);
  const deliveryGross = grossCharge(quote.deliveryPriceKop, quote.deliveryVatMode, quote.deliveryVatRateBps);
  const missing = quote.sku === null || goodsGross === null || deliveryGross === null;
  const skuMismatch = quote.sku !== null && normalizedSku(quote.sku) !== normalizedSku(requestedSku);
  const flags: QuoteFlag[] = [];
  if (quote.unit === "pack") flags.push("pack_unit");
  if (quote.vatMode === "excluded") flags.push("vat_extra");
  if ((quote.deliveryPriceKop ?? 0) > 0) flags.push("delivery_extra");
  if (skuMismatch) flags.push("sku_mismatch");
  if (missing) flags.push("missing_field");
  return {
    ...quote,
    unitsPerPack,
    purchaseUnits,
    comparisonTotalKop: !skuMismatch && quote.sku !== null && goodsGross !== null && deliveryGross !== null
      ? goodsGross + deliveryGross
      : null,
    decision: missing || skuMismatch ? "manual_review" : "comparable",
    flags,
    evidenceByCondition,
  };
}

export function extractByRules(preset: Preset): NormalizedOffer[] {
  return offerIds(preset).map((id) => {
    const lines = preset.sources.filter((line) => offerSourceId(line) === id);
    const quote = readQuote(id, lines);
    const evidence = emptyEvidence<string>();
    for (const condition of conditions) {
      const conditionLines = lines.filter((line) => line.conditions.includes(condition));
      const independent = conditionLines.filter((line) => supportedBy(condition, readQuote(id, [line])));
      const contributing = equalFields(condition, quote, readQuote(id, independent)) ? independent : conditionLines;
      evidence[condition] = contributing.map((line) => line.id);
    }
    return normalizeOffer(quote, preset.requestedSku, preset.requestedUnits, evidence);
  });
}

function verifiedQuote(candidate: ModelQuote, preset: Preset): NormalizedOffer | null {
  const ownLines = preset.sources.filter((line) => offerSourceId(line) === candidate.id);
  const evidence = emptyEvidence<string>();
  const fullQuote = readQuote(candidate.id, ownLines);
  for (const condition of conditions) {
    const citedLines: SourceLine[] = [];
    const quotes: string[] = [];
    let skuCited = false;
    for (const clip of candidate.evidenceByCondition[condition]) {
      const line = ownLines.find((item) => item.id === clip.sourceId);
      const quote = normalizedText(clip.quote);
      if (!line || !line.conditions.includes(condition) || !quote) return null;
      const normalizedLine = normalizedText(line.text);
      const matches = condition === "sku" ? containsUnclippedSkuQuote(normalizedLine, quote, candidate.sku) : normalizedLine.includes(quote);
      if (!matches) return null;
      if (condition === "sku" && candidate.sku !== null && containsSkuToken(quote, candidate.sku)) {
        skuCited = true;
      }
      quotes.push(quote);
      if (!evidence[condition].includes(line.id)) {
        evidence[condition].push(line.id);
        citedLines.push(line);
      }
    }
    if (condition === "sku" && candidate.sku !== null && !skuCited) return null;
    if (!equalFields(condition, candidate, readQuote(candidate.id, citedLines))) return null;
    if (!equalFields(condition, candidate, fullQuote)) return null;
    if (condition !== "sku" && supportedBy(condition, candidate)
      && !quotedTermsMatch(condition, quotes.join("\n"), candidate)) return null;
  }
  return normalizeOffer(fullQuote, preset.requestedSku, preset.requestedUnits, evidence);
}

export function verifyModelExtraction(output: ModelExtraction, preset: Preset): NormalizedOffer[] | null {
  const ids = offerIds(preset);
  const byId = new Map(output.offers.map((offer) => [offer.id, offer]));
  if (output.offers.length !== ids.length || byId.size !== ids.length) return null;
  const offers: NormalizedOffer[] = [];
  for (const id of ids) {
    const candidate = byId.get(id);
    if (!candidate) return null;
    const verified = verifiedQuote(candidate, preset);
    if (!verified) return null;
    offers.push(verified);
  }
  return offers;
}
