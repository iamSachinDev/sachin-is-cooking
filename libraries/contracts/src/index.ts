// Company-wide data contracts. Platforms never import each other; they share types here.
// Rename a field and every platform that uses it fails to build in the same PR.

/** A person using any SachinIsCooking product. */
export interface UserProfile {
  id: string;
  name: string;
  heightCm: number;
  weightKg: number;
}

/** Produced by gym, consumed by diet. */
export interface WorkoutSummary {
  userId: string;
  date: string; // ISO date, e.g. "2026-12-13"
  minutes: number;
  caloriesBurned: number;
}

/** Produced by vacation, usable by gym and diet (for example, travel weeks). */
export interface TripSummary {
  userId: string;
  destination: string;
  startDate: string; // ISO date
  endDate: string; // ISO date
}
