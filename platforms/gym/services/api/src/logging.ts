import type { FastifyError, FastifyRequest } from "fastify";

// Log redaction (spec task 12, behaviour 34). Logs, error traces and monitoring never carry raw documents,
// imported text, medical values, tokens, prompts or AI responses. Log lines carry ids, durations, status codes and
// sanitised error categories only. Three rules, each with a test in imports/canary.test.ts:
//  1. A request is logged as method plus the matched route pattern (`/api/v1/profile-imports/:importId`), never the
//     real path, query string, headers or body. A path no route matched logs its first segment only.
//  2. An error is logged as its class name, a whole-number status from 400 to 599, and a category. Never its
//     message, stack, cause or details: a message can carry imported text.
//  3. A log call may only add the fields in LOG_FIELDS; anything else (a query, a body, a value) is dropped.
// Monitoring: the vendor is [TBC] in the spec. Request-body capture must be disabled there as well; this file
// cannot enforce that.

/** Fields a log call may carry. Everything else is dropped before it is written. */
export const LOG_FIELDS: ReadonlySet<string> = new Set([
  "req",
  "res",
  "err",
  "errorName",
  "signal",
  "importId",
  "durationMs",
  "category",
]);

const MAX_FIRST_SEGMENT = 64;
const ERROR_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

function read<T>(get: () => T): T | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}

/** Method and the matched route pattern. For a path no route matched, only its first segment (up to 64 characters). */
export function serializeRequest(request: FastifyRequest): { method: string; path: string } {
  const method = read(() => request.method);
  const pattern = read(() => request.routeOptions?.url);
  if (typeof pattern === "string" && pattern.startsWith("/")) {
    return { method: typeof method === "string" ? method : "UNKNOWN", path: pattern };
  }
  const url = read(() => request.url);
  const path = typeof url === "string" ? url.split("?")[0] : "";
  const first = path.split("/")[1] ?? "";
  return {
    method: typeof method === "string" ? method : "UNKNOWN",
    path: first === "" ? "/" : `/${first.slice(0, MAX_FIRST_SEGMENT)}`,
  };
}

/** The status code only. */
export function serializeResponse(reply: unknown): { statusCode?: number } {
  const status = read(() => (reply as { statusCode?: unknown } | null | undefined)?.statusCode);
  return typeof status === "number" && Number.isInteger(status) ? { statusCode: status } : {};
}

/** Class name, a status from 400 to 599 if the error has one, and a category. Never the message or the stack. */
export function serializeError(error: unknown): { type: string; statusCode?: number; category: string } {
  const name = error instanceof Error ? read(() => error.name) : undefined;
  const type = typeof name === "string" && ERROR_NAME.test(name) ? name : "Error";
  const status = typeof error === "object" && error !== null ? read(() => (error as { statusCode?: unknown }).statusCode) : undefined;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) {
    return { type, statusCode: status, category: status < 500 ? "client_error" : "server_error" };
  }
  return { type, category: "unhandled" };
}

/** pino `formatters.log`: keeps only the listed fields. */
export function keepLoggableFields(object: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(object)) {
    if (LOG_FIELDS.has(key)) kept[key] = object[key];
  }
  return kept;
}

// Fastify types the `err` serializer as returning `message` and `stack`. Ours deliberately returns neither, so the
// type is widened here, in one place, and the tests prove what it really returns.
type FastifyErrSerializer = (error: FastifyError) => { type: string; message: string; stack: string };

/** The logger options shared by every build of the app. */
export const logOptions = {
  serializers: {
    req: serializeRequest,
    res: serializeResponse,
    err: serializeError as unknown as FastifyErrSerializer,
  },
  formatters: { log: keepLoggableFields },
};
