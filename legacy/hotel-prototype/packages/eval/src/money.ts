import type { VatMode } from "../../../contracts/v1/types.js";

export function roundHalfAway(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) throw new RangeError("Rounding needs a positive denominator");
  const sign = numerator < 0n ? -1n : 1n;
  const magnitude = numerator * sign;
  const rounded = Number(sign * ((2n * magnitude + denominator) / (2n * denominator)));
  if (!Number.isSafeInteger(rounded)) throw new RangeError("Result is outside the safe integer range");
  return rounded;
}

export function grossCharge(baseKop: number | null, mode: VatMode, rateBps: number | null): number | null {
  if (baseKop === null || mode === "unknown") return null;
  if (mode === "included" || mode === "exempt") return baseKop;
  if (rateBps === null) return null;
  return baseKop + roundHalfAway(BigInt(baseKop) * BigInt(rateBps), 10_000n);
}
