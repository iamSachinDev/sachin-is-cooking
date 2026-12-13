import type { WorkoutSummary } from "@sic/contracts";
import { greet } from "@sic/shared";

/** Placeholder: returns a hard-coded workout until real data exists. */
export function todaysWorkout(userId: string): WorkoutSummary {
  return {
    userId,
    date: new Date().toISOString().slice(0, 10),
    minutes: 45,
    caloriesBurned: 350,
  };
}

console.log(greet("gym"), todaysWorkout("demo-user"));
