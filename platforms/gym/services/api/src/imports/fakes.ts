import type { Clock, Extractor, Ids, SessionResolver } from "./ports.js";

// Fakes for Phase 1 and tests (spec task 6): no real provider, no real clock, no real session. Part 0 has no
// session yet, so the session here is a header a test sets, and its name says so.

type Respond = unknown | ((text: string) => unknown | Promise<unknown>);

/** A fake AI provider. It returns what the test tells it to, counts its calls and keeps the last text it was
 * given. It never sees a customer id. */
export class FakeExtractor implements Extractor {
  calls = 0;
  lastText: string | null = null;
  private failure: unknown;
  private hasFailure = false;

  constructor(
    private respond: Respond,
    options: { failWith?: unknown } = {},
  ) {
    if ("failWith" in options) this.failWith(options.failWith);
  }

  /** Makes every later call throw this value (a forced provider failure). */
  failWith(error: unknown): void {
    this.failure = error;
    this.hasFailure = true;
  }

  async extract(input: { text: string }): Promise<unknown> {
    this.calls += 1;
    this.lastText = input.text;
    if (this.hasFailure) throw this.failure;
    return typeof this.respond === "function" ? await (this.respond as (text: string) => unknown)(input.text) : this.respond;
  }
}

export class FixedClock implements Clock {
  private ms: number;

  constructor(iso = "2026-12-14T10:00:00.000Z") {
    this.ms = new Date(iso).getTime();
  }

  now(): Date {
    return new Date(this.ms);
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

export class SequentialIds implements Ids {
  private n = 0;

  constructor(private readonly prefix = "imp") {}

  next(): string {
    this.n += 1;
    return `${this.prefix}-${this.n}`;
  }
}

/** A FAKE session: the customer id is the value of a request header. For tests only, until Part 0 provides a
 * real session. Production code must never register this. */
export function fakeSession(header = "x-fake-session-customer"): SessionResolver {
  return (request) => {
    const value = request.headers[header];
    return typeof value === "string" && value.length > 0 ? value : null;
  };
}
