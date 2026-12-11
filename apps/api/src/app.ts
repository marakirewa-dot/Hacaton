import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import fastify from "fastify";
import type { FastifyReply, FastifyRequest, FastifyServerOptions } from "fastify";
import { evaluateSuite, loadSuites, pilotRequestDigest, pilotRequestId } from "@hacaton/eval";
import type { Suite } from "@hacaton/eval";
import type { ErrorCode, PilotResponse } from "../../../contracts/v1/types.js";
import { createCatalog, scenarioResponse } from "./catalog.js";
import { readLlmSettings } from "./config.js";
import type { LlmSettings } from "./config.js";
import { createExtractor } from "./llm.js";
import type { ExtractorOptions } from "./llm.js";
import { ApiError, validInput, validOutput } from "./protocol.js";
import type { QuotaStore } from "./quota.js";
import { InMemoryReceiptStore } from "./receipts.js";
import type { ReceiptStore, StoredReceipt } from "./receipts.js";
import { schemas } from "./schemas.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  trustProxy?: FastifyServerOptions["trustProxy"];
  revision?: string;
  suiteData?: Suite[];
  activeSuiteVersion?: string;
  spaRoot?: string;
  llm?: LlmSettings;
  extractor?: ExtractorOptions;
  receiptStore?: ReceiptStore;
  quotaStore?: QuotaStore;
}

const sessionPattern = /^[A-Za-z0-9_-]{1,64}$/;
const receiptLogHistorySize = 4096;

function defaultSpaRoot(): string {
  const dist = new URL("../../web/dist/", import.meta.url);
  return fileURLToPath(existsSync(new URL("index.html", dist)) ? dist : new URL("../public/", import.meta.url));
}

function readTrustProxy(raw: string | undefined) {
  const value = raw?.trim();
  if (!value || value.toLowerCase() === "false") return false;
  if (value.toLowerCase() === "true") return true;
  if (!/^\d+$/.test(value)) return value;
  const hops = Number(value);
  if (!Number.isSafeInteger(hops)) throw new Error("Invalid TRUST_PROXY hop count");
  // Fastify rejects forwarded headers when trust is based on hop count alone.
  return false;
}

function sessionId(request: FastifyRequest, reply: FastifyReply): string {
  const header = request.headers["x-session-id"];
  if (typeof header === "string" && sessionPattern.test(header)) return header;
  const previous = request.headers.cookie?.split(";").map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("hacaton_session="))?.slice("hacaton_session=".length);
  if (previous && sessionPattern.test(previous)) return previous;
  const id = randomUUID();
  const secure = request.protocol === "https" ? "; Secure" : "";
  reply.header("Set-Cookie", `hacaton_session=${id}; Path=/; HttpOnly; SameSite=Lax${secure}`);
  return id;
}

function errorReply(reply: FastifyReply, request: FastifyRequest, status: number, code: ErrorCode) {
  return reply.code(status).send(validOutput(schemas.error, { code, requestId: request.id }));
}

function matchingReceipt(record: StoredReceipt, digest: string): PilotResponse {
  if (record.digest !== digest) throw new ApiError(409, "submission_conflict");
  return record.receipt;
}

export function buildApp(options: AppOptions = {}) {
  const select = createCatalog(
    options.suiteData ?? loadSuites(),
    options.activeSuiteVersion ?? process.env.ACTIVE_SUITE_VERSION ?? "kp-v2",
  );
  const extractorOptions = options.quotaStore ? { ...options.extractor, quotaStore: options.quotaStore } : options.extractor;
  const extract = createExtractor(options.llm ?? readLlmSettings(), extractorOptions);
  const receipts = options.receiptStore ?? new InMemoryReceiptStore();
  const loggedReceipts = new Set<string>();
  const revision = options.revision || process.env.REVISION || "dev";
  const server = fastify({
    logger: options.logger ?? { level: "info" },
    trustProxy: options.trustProxy ?? readTrustProxy(process.env.TRUST_PROXY),
    bodyLimit: 16 * 1024,
    genReqId: () => randomUUID(),
  });

  server.setNotFoundHandler((request, reply) => errorReply(reply, request, 404, "not_found"));
  server.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) return errorReply(reply, request, error.status, error.code);
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE") return errorReply(reply, request, 413, "payload_too_large");
    if (code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") return errorReply(reply, request, 400, "invalid_request");
    if (error instanceof Error && "statusCode" in error && error.statusCode === 400) {
      return errorReply(reply, request, 400, "invalid_json");
    }
    request.log.error({ err: error }, "Request failed");
    return errorReply(reply, request, 500, "internal_error");
  });

  server.get("/healthz", async (request, reply) => {
    reply.header("X-Hacaton-Request-Id", request.id).header("Cache-Control", "no-store");
    return validOutput(schemas.health, { status: "ok", revision });
  });

  server.get("/api/v1/scenario", async (request) => {
    const { suite, preset } = select(validInput(schemas.scenarioQuery, request.query));
    return validOutput(schemas.scenario, scenarioResponse(suite, preset));
  });

  server.post("/api/v1/extract", async (request, reply) => {
    const input = validInput(schemas.extractRequest, request.body);
    const { preset } = select(input);
    const result = await extract(preset, sessionId(request, reply));
    return validOutput(schemas.extract, { ...input, requestId: request.id, ...result });
  });

  server.post("/api/v1/evaluate", async (request) => {
    const input = validInput(schemas.evaluateRequest, request.body);
    return validOutput(schemas.evaluate, evaluateSuite(select(input).suite, input));
  });

  server.post("/api/v1/pilot-request", async (request, reply) => {
    const validated = validInput(schemas.pilotRequest, request.body);
    const submissionId = validated.submissionId.toLowerCase();
    const input = { ...validated, submissionId };
    const digest = pilotRequestDigest(input);
    let record = await receipts.get(submissionId);
    if (!record) {
      const result = evaluateSuite(select(input).suite, input);
      const eligible = input.kind === "shadow_pilot"
        ? result.candidates.some((candidate) => candidate.id === input.profileId && candidate.decision === "shadow_pilot")
        : result.poolPreview?.profileId === input.profileId;
      if (!eligible) throw new ApiError(409, "not_eligible");

      const receipt = validOutput<PilotResponse>(schemas.pilot, {
        status: "accepted_demo",
        kind: input.kind,
        requestId: pilotRequestId(input),
      });
      record = (await receipts.putIfAbsent(submissionId, { digest, receipt })).record;
    }

    const accepted = matchingReceipt(record, digest);
    if (!loggedReceipts.has(accepted.requestId)) {
      request.log.info({
        event: "pilot_request_received",
        requestId: accepted.requestId,
        submissionId,
        kind: input.kind,
        profileId: input.profileId,
        scenarioId: input.scenarioId,
        suiteVersion: input.suiteVersion,
        scoringVersion: input.scoringVersion,
        monthlyPackages: input.monthlyPackages,
        overrides: input.overrides,
      }, "pilot_request_received");
      if (loggedReceipts.size >= receiptLogHistorySize) {
        const oldest = loggedReceipts.values().next();
        if (!oldest.done) loggedReceipts.delete(oldest.value);
      }
      loggedReceipts.add(accepted.requestId);
    }
    return reply.code(202).send(accepted);
  });

  void server.register(fastifyStatic, {
    root: options.spaRoot ?? defaultSpaRoot(),
    wildcard: false,
    index: false,
  });
  const shell = (_request: FastifyRequest, reply: FastifyReply) => reply.sendFile("index.html");
  for (const route of ["/", "/conditions", "/crash-test", "/results", "/pilot"]) server.get(route, shell);
  server.get<{ Params: { "*": string } }>("/report/*", (request, reply) => {
    if (request.params["*"].includes(".")) throw new ApiError(404, "not_found");
    return shell(request, reply);
  });
  return server;
}
