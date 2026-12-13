import type { WorkoutSummary } from "@sic/contracts";
import { greet } from "@sic/shared";

/**
 * Placeholder: diet reacts to a gym workout through the shared contract,
 * never by importing from the gym platform.
 */
export function calorieTarget(baseKcal: number, workout?: WorkoutSummary): number {
  return baseKcal + (workout?.caloriesBurned ?? 0);
}

const demoWorkout: WorkoutSummary = {
  userId: "demo-user",
  date: new Date().toISOString().slice(0, 10),
  minutes: 45,
  caloriesBurned: 350,
};

console.log(greet("diet"), calorieTarget(2000, demoWorkout));
