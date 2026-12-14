import type { WorkoutSummary } from "@sic/contracts";
import Fastify, { type FastifyInstance } from "fastify";
import { frameworkErrorHandler, registerErrorHandling } from "./errors.js";
import type { ImportsDeps } from "./imports/ports.js";
import { registerImportRoutes } from "./imports/routes.js";
import { logOptions } from "./logging.js";

/** Placeholder: returns a hard-coded workout until real data exists. */
export function todaysWorkout(userId: string): WorkoutSummary {
  return {
    userId,
    date: new Date().toISOString().slice(0, 10),
    minutes: 45,
    caloriesBurned: 350,
  };
}

export interface BuildAppOptions {
  /** Capture log lines (used by tests). When set, logging is on whatever NODE_ENV is. */
  logStream?: { write(line: string): void };
  /** Log level when `logStream` is set (default "info"). Tests use "trace" to prove nothing leaks even there. */
  logLevel?: string;
  /** The import routes (spec Phase 1). Registered only when given: production passes nothing until Part 0. */
  imports?: ImportsDeps;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const logger =
    options.logStream !== undefined
      ? { level: options.logLevel ?? "info", stream: options.logStream, ...logOptions }
      : process.env.NODE_ENV !== "test"
        ? { ...logOptions }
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

  if (options.imports !== undefined) registerImportRoutes(app, options.imports);

  return app;
}
