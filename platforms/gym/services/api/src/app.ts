import type { WorkoutSummary } from "@sic/contracts";
import Fastify, { type FastifyInstance } from "fastify";

/** Placeholder: returns a hard-coded workout until real data exists. */
export function todaysWorkout(userId: string): WorkoutSummary {
  return {
    userId,
    date: new Date().toISOString().slice(0, 10),
    minutes: 45,
    caloriesBurned: 350,
  };
}

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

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
