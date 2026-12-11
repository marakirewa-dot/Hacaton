import { useEffect, useState } from "react";
import type { ErrorCode, ErrorResponse, EvaluateResponse } from "../../../contracts/v1/types.js";
import { evaluationInput, type Flow } from "./flow.js";

const messages: Record<ErrorCode, string> = {
  invalid_json: "Сервер не смог прочитать запрос.",
  invalid_request: "Проверьте параметры запроса.",
  payload_too_large: "Размер запроса превышает лимит.",
  not_found: "Страница или данные не найдены.",
  scenario_not_found: "Сценарий не найден.",
  sample_not_found: "Пресет не найден.",
  version_mismatch: "Эта пара версий недоступна.",
  not_eligible: "По этому расчёту заявка недоступна.",
  submission_conflict: "Эта заявка уже принята с другими параметрами.",
  internal_error: "Сервер не смог выполнить запрос.",
};

type Method = "GET" | "POST" | "HEAD";
type Cancellation = ReturnType<typeof cancellableRequest>;
interface HttpResponse {
  status: number;
  text: string;
  header: (name: string) => string | null;
}

function requestWithXhr(path: string, method: Method, body?: string, cancellation?: Cancellation): Promise<HttpResponse> {
  return new Promise<HttpResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, path);
    if (method === "POST") xhr.setRequestHeader("Content-Type", "application/json");
    if (method === "HEAD") xhr.setRequestHeader("Cache-Control", "no-cache");
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText, header: (name) => xhr.getResponseHeader(name) });
    xhr.onerror = () => reject(new TypeError("Network request failed"));
    xhr.onabort = () => reject(new Error("Request cancelled"));
    cancellation?.setXhrAbort(() => xhr.abort());
    xhr.send(body ?? null);
  }).finally(() => cancellation?.setXhrAbort(undefined));
}

async function request(path: string, method: Method, body?: string, cancellation?: Cancellation): Promise<HttpResponse> {
  if (cancellation?.cancelled) throw new Error("Request cancelled");
  if (typeof fetch !== "function") return requestWithXhr(path, method, body, cancellation);
  const response = await fetch(path, {
    method,
    ...(method === "POST" ? { headers: { "Content-Type": "application/json" } } : {}),
    ...(body === undefined ? {} : { body }),
    ...(method === "HEAD" ? { cache: "no-store" } : {}),
    ...(cancellation?.signal ? { signal: cancellation.signal } : {}),
  });
  return { status: response.status, text: method === "HEAD" ? "" : await response.text(), header: (name) => response.headers.get(name) };
}

function success(status: number): boolean {
  return status >= 200 && status < 300;
}

async function requestJson<T>(path: string, method: "GET" | "POST", body?: string, cancellation?: Cancellation): Promise<T> {
  const response = await request(path, method, body, cancellation);
  let data: T | ErrorResponse | undefined;
  try { data = JSON.parse(response.text); } catch { /* Report malformed bodies below. */ }
  if (!success(response.status)) {
    const error = data as ErrorResponse | undefined;
    const message = error?.code ? messages[error.code] : undefined;
    throw new Error(message ?? "Сервер вернул ошибку HTTP " + response.status + ".");
  }
  if (data === undefined) throw new Error("Сервер вернул ответ в неподдерживаемом формате.");
  return data as T;
}

export function postJson<T>(path: string, body: unknown, cancellation?: Cancellation): Promise<T> {
  return requestJson<T>(path, "POST", JSON.stringify(body), cancellation);
}

export async function healthRequestId(): Promise<string | null> {
  const response = await request("/healthz", "HEAD");
  return success(response.status) ? response.header("X-Hacaton-Request-Id") : null;
}

export function describeError(error: unknown): string {
  return error instanceof TypeError ? "Связь с сервером недоступна. Повторите запрос."
    : error instanceof Error ? error.message : "Не удалось выполнить запрос.";
}

export function cancellableRequest() {
  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  let cancelled = false;
  let xhrAbort: (() => void) | undefined;
  return {
    signal: controller?.signal,
    get cancelled() { return cancelled; },
    setXhrAbort(abort: (() => void) | undefined) { xhrAbort = abort; },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      controller?.abort();
      xhrAbort?.();
    },
  };
}

type Resource<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; message: string };

export function useJson<T>(url: string, body?: string): Resource<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([url, body, attempt]);
  const [response, setResponse] = useState<{ key: string; resource: Resource<T> }>();
  useEffect(() => {
    const cancellation = cancellableRequest();
    void requestJson<T>(url, body === undefined ? "GET" : "POST", body, cancellation).then((data) => {
      if (!cancellation.cancelled) setResponse({ key, resource: { status: "ready", data } });
    }, (error: unknown) => {
      if (!cancellation.cancelled) setResponse({ key, resource: { status: "error", message: describeError(error) } });
    });
    return () => cancellation.cancel();
  }, [body, key, url]);
  const resource: Resource<T> = response?.key === key ? response.resource : { status: "loading" };
  return { ...resource, retry: () => setAttempt((value) => value + 1) };
}

export function useEvaluation(flow: Flow) {
  return useJson<EvaluateResponse>("/api/v1/evaluate", JSON.stringify(evaluationInput(flow)));
}
