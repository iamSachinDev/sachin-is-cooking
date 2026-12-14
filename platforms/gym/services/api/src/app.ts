import type { WorkoutSummary } from "@sic/contracts";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { frameworkErrorHandler, registerErrorHandling } from "./errors.js";

/** Placeholder: returns a hard-coded workout until real data exists. */
export function todaysWorkout(userId: string): WorkoutSummary {
  return {
    userId,
    date: new Date().toISOString().slice(0, 10),
    minutes: 45,
    caloriesBurned: 350,
  };
}

// Request logs carry the method and the path only. The query string, headers and body are never logged: a query
// can hold a token or imported text (spec behaviour 34).
const requestLogSerializers = {
  req(request: FastifyRequest) {
    const url = request.url ?? "";
    const q = url.indexOf("?");
    return { method: request.method, path: q === -1 ? url : url.slice(0, q) };
  },
};

export interface BuildAppOptions {
  /** Capture log lines (used by tests). When set, logging is on whatever NODE_ENV is. */
  logStream?: { write(line: string): void };
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const logger =
    options.logStream !== undefined
      ? { level: "info", stream: options.logStream, serializers: requestLogSerializers }
      : process.env.NODE_ENV !== "test"
        ? { serializers: requestLogSerializers }
        : false;
  const app = Fastify({ logger, frameworkErrors: frameworkErrorHandler });
  registerErrorHandling(app);

  // Liveness/readiness probe target for Kubernetes and Docker.
  app.get("/health", async () => ({ status: "ok" }));

  // The response body is the shared WorkoutSummary contract (consumed by diet).
  app.get<{ Querystring: { userId?: string } }>("/workouts/today", async (request, reply) => {
    const { userId } = request.query;
    if (!userId) {
      return reply.code(400).send({ error: "userId is required" });
    }
    return todaysWorkout(userId);
  });

  return app;
}
