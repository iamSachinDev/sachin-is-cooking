import type { TripSummary } from "@sic/contracts";
import { greet } from "@sic/shared";

/** Placeholder: returns a hard-coded trip until real data exists. */
export function upcomingTrip(userId: string): TripSummary {
  return { userId, destination: "[TBC]", startDate: "2027-01-10", endDate: "2027-01-17" };
}

console.log(greet("vacation"), upcomingTrip("demo-user"));
