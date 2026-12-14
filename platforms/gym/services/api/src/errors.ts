import type { FastifyError, FastifyInstance, FastifyReply, FastifyServerOptions } from "fastify";

/** Shared error body: `{code, message, status, requestId, details?}` (spec behaviour 5 to 11 header). */
export interface ErrorBody {
  code: string;
  message: string;
  status: number;
  requestId: string;
  details?: unknown;
}

/** Throw this from a route to return a specific, safe error. Message and details are sent to the client as written. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Client errors raised by Fastify itself get a fixed message, so nothing from the request is ever echoed back.
const CLIENT_ERRORS: Record<number, { code: string; message: string }> = {
  400: { code: "BAD_REQUEST", message: "The request could not be read" },
  401: { code: "UNAUTHENTICATED", message: "Authentication is required" },
  403: { code: "FORBIDDEN", message: "Not allowed" },
  404: { code: "NOT_FOUND", message: "Not found" },
  409: { code: "CONFLICT", message: "The request conflicts with the current state" },
  412: { code: "PRECONDITION_FAILED", message: "A precondition was not met" },
  413: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large" },
  415: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Unsupported content type" },
  422: { code: "UNPROCESSABLE", message: "The request could not be processed" },
  429: { code: "RATE_LIMITED", message: "Too many requests" },
};

function body(status: number, code: string, message: string, requestId: string, details?: unknown): ErrorBody {
  return details === undefined ? { code, message, status, requestId } : { code, message, status, requestId, details };
}

/** Registers the request-id header, the 404 handler and the error handler on the app. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  app.setNotFoundHandler((request, reply) => {
    const e = CLIENT_ERRORS[404];
    return reply.code(404).send(body(404, e.code, e.message, request.id));
  });

  // `error` is typed as unknown on purpose: a route can throw null, a string or any other value, and the
  // handler itself must never fail on it (a crash here would send Fastify's own body, with the internal message).
  app.setErrorHandler((error: unknown, request, reply) => {
    try {
      // An ApiError status outside 400 to 599 is a programming mistake: it must not become a 200 or a framework
      // error, so it falls through to the shared 500 below.
      if (error instanceof ApiError && isErrorStatus(error.status)) {
        // Fastify serialises the body after `send` returns, so a failure there would bypass this try/catch and
        // send Fastify's own message. Details are therefore turned into a plain copy here, or dropped.
        const details = plainDetails(error.details);
        return reply.code(error.status).send(body(error.status, error.code, error.message, request.id, details));
      }
      const statusCode =
        !(error instanceof ApiError) && typeof error === "object" && error !== null
          ? (error as Partial<FastifyError>).statusCode
          : undefined;
      // Only a whole number counts: 400.5, "404", NaN and the like are a 500. A client status with no table entry
      // (418, 451, 499) becomes a plain 400 with the fixed message, so the HTTP status, the body status and the
      // code always agree and nothing from the error shapes the response.
      const status = typeof statusCode === "number" && Number.isInteger(statusCode) ? statusCode : 500;
      if (status >= 400 && status < 500) {
        const known = CLIENT_ERRORS[status];
        const sent = known ? status : 400;
        const e = known ?? CLIENT_ERRORS[400];
        return reply.code(sent).send(body(sent, e.code, e.message, request.id));
      }
      // Log the error name only: a message could carry imported text (spec behaviour 34).
      request.log.error({ errorName: safeErrorName(error) }, "unhandled error");
      return reply.code(500).send(body(500, "INTERNAL_ERROR", "Something went wrong", request.id));
    } catch {
      return sendFallback500(reply, request.id);
    }
  });
}

const MAX_DETAILS_CHARS = 64 * 1024;

/**
 * A plain JSON copy of `details`, or undefined when it cannot be serialised (BigInt, a circular structure, a
 * throwing getter or toJSON) or is larger than 64 KB. The ApiError's status, code and message are still sent.
 * Parsing the text back also means Fastify later serialises plain data that cannot throw.
 */
function plainDetails(details: unknown): unknown {
  if (details === undefined) return undefined;
  try {
    const text = JSON.stringify(details);
    if (text === undefined || text.length > MAX_DETAILS_CHARS) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isErrorStatus(status: unknown): status is number {
  return typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599;
}

function safeErrorName(error: unknown): string {
  try {
    return error instanceof Error ? error.name : typeof error;
  } catch {
    return "unknown";
  }
}

// Last resort when the handler itself throws: constants and the request id only. If even this fails, a literal body.
function sendFallback500(reply: FastifyReply, requestId: string): FastifyReply {
  try {
    return reply.code(500).send(body(500, "INTERNAL_ERROR", "Something went wrong", String(requestId)));
  } catch {
    return reply
      .code(500)
      .type("application/json")
      .send('{"code":"INTERNAL_ERROR","message":"Something went wrong","status":500}');
  }
}

/**
 * Fastify raises a malformed URL (for example /%zz) before any hook or handler runs, so the shared handlers never
 * see it. Passed to `Fastify({ frameworkErrors })`: same body shape, a request id, and nothing from the URL echoed.
 */
export const frameworkErrorHandler: NonNullable<FastifyServerOptions["frameworkErrors"]> = (_error, request, reply) => {
  // The option's reply type is generic over the route; the plain FastifyReply is all this handler needs.
  const res = reply as unknown as FastifyReply;
  const e = CLIENT_ERRORS[400];
  void res.header("x-request-id", request.id).code(400).send(body(400, e.code, e.message, request.id));
};
