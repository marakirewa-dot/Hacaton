import { createHash } from "node:crypto";
import type { PilotRequest } from "../../../contracts/v1/types.js";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const fields = value as Record<string, unknown>;
    const pairs = Object.keys(fields).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(fields[key])}`);
    return `{${pairs.join(",")}}`;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError("Expected a JSON value");
  return serialized;
}

export function pilotRequestDigest(request: PilotRequest): string {
  return createHash("sha256").update(canonicalJson(request), "utf8").digest("hex");
}

export function pilotRequestId(request: PilotRequest): string {
  return `pr_${pilotRequestDigest(request).slice(0, 16)}`;
}
