/** Import lifecycle (spec behaviour 12). VALIDATING is folded into CREATED -> PROCESSING. */
export const IMPORT_STATES = [
  "CREATED",
  "PROCESSING",
  "NEEDS_REVIEW",
  "CONFIRMED",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;

export type ImportState = (typeof IMPORT_STATES)[number];

const NEXT: Record<ImportState, readonly ImportState[]> = {
  CREATED: ["PROCESSING", "FAILED", "CANCELLED"],
  PROCESSING: ["NEEDS_REVIEW", "FAILED", "CANCELLED"],
  NEEDS_REVIEW: ["CONFIRMED", "FAILED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

// A state read from storage or a request is a plain string. Look it up in a Map so a name such as
// "constructor" is just an unknown state, never an Object.prototype member.
const NEXT_BY_NAME: ReadonlyMap<string, readonly ImportState[]> = new Map(Object.entries(NEXT));

export class IllegalTransitionError extends Error {
  constructor(
    readonly from: ImportState,
    readonly to: ImportState,
  ) {
    super(`Illegal import transition ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function canTransition(from: ImportState, to: ImportState): boolean {
  return NEXT_BY_NAME.get(from)?.includes(to) ?? false;
}

/** An unknown state is not terminal: it is not a state at all. */
export function isTerminal(state: ImportState): boolean {
  return NEXT_BY_NAME.get(state)?.length === 0;
}

/** Returns the new state, or throws IllegalTransitionError. The server is the only place this is decided. */
export function transition(from: ImportState, to: ImportState): ImportState {
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
  return to;
}
