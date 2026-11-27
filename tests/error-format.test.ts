/**
 * Tests for cause-chain–preserving error formatter.
 *
 * Coverage hits every branch:
 *   - non-Error short-circuit (string, number, null, undefined,
 *     plain object) — exercises `String(err)` for each runtime
 *     stringification quirk.
 *   - Error with no cause → message only.
 *   - Error with Error cause → joined with ": ".
 *   - Error with non-Error cause → walk terminates, cause
 *     content dropped.
 *   - Multi-level cause chain → all messages joined in order.
 *   - Cyclic chain → terminated at the first repeat.
 *   - Real undici `fetch()` round-trip — directly addresses the
 *     "DI hooks don't test third-party library behavior"
 *     guidance: the only way to verify the helper handles undici's
 *     `TypeError("fetch failed", { cause })` shape is to observe
 *     the real shape thrown by the runtime, not a fake. It fetches a
 *     loopback port nothing listens on, since the check refuses every
 *     host off the loopback (board task 4c08560c).
 */

import { describe, it, expect } from "vitest";
import { formatErrorChain } from "../src/error-format.js";
import { closedPort } from "./_closed-port.js";

describe("formatErrorChain", () => {
  it("returns String(err) for a non-Error string", () => {
    expect(formatErrorChain("oops")).toBe("oops");
  });

  it("returns String(err) for a non-Error number", () => {
    expect(formatErrorChain(42)).toBe("42");
  });

  it("returns 'null' for a null input", () => {
    expect(formatErrorChain(null)).toBe("null");
  });

  it("returns 'undefined' for an undefined input", () => {
    expect(formatErrorChain(undefined)).toBe("undefined");
  });

  it("returns String(err) for a plain object input", () => {
    expect(formatErrorChain({ a: 1 })).toBe("[object Object]");
  });

  it("returns the plain message for an Error with no cause", () => {
    expect(formatErrorChain(new Error("plain"))).toBe("plain");
  });

  it("joins outer message with Error cause message", () => {
    const inner = new Error("inner reason");
    const outer = new Error("outer", { cause: inner });
    expect(formatErrorChain(outer)).toBe("outer: inner reason");
  });

  it("walks a 3-level cause chain in walk order", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    const c = new Error("c", { cause: b });
    expect(formatErrorChain(c)).toBe("c: b: a");
  });

  it("drops a non-Error cause and stops the walk there", () => {
    const outer = new Error("outer", { cause: "string-cause" });
    expect(formatErrorChain(outer)).toBe("outer");
  });

  it("short-circuits a 2-cycle without infinite recursion", () => {
    const a = new Error("a");
    const b = new Error("b");
    a.cause = b;
    b.cause = a;
    expect(formatErrorChain(a)).toBe("a: b");
  });

  it("short-circuits a self-cycle", () => {
    const a = new Error("a");
    a.cause = a;
    expect(formatErrorChain(a)).toBe("a");
  });

  it("does not repeat a chain the wrapper's message already ends with", () => {
    // The shape a handler writes to keep a transaction's refusal reachable:
    // the sentence carries the inner chain, and the cause carries the error.
    const refusal = new Error("TASK_NOT_OWNER: held by someone else", { cause: new Error("row 7") });
    const wrapper = new Error(`task_update failed: ${formatErrorChain(refusal)}`, { cause: refusal });
    expect(formatErrorChain(wrapper)).toBe("task_update failed: TASK_NOT_OWNER: held by someone else: row 7");
  });

  it("stops at the first message that carries the rest, and keeps what it does not carry", () => {
    // b's message carries a, so the chain below b is a alone, once; c's
    // does not carry b's, so c joins it.
    const a = new Error("a");
    const b = new Error("b: a", { cause: a });
    const c = new Error("c", { cause: b });
    expect(formatErrorChain(c)).toBe("c: b: a");
    // A cause that merely appears inside, not at the end, still joins.
    const inner = new Error("x");
    expect(formatErrorChain(new Error("x then y", { cause: inner }))).toBe("x then y: x");
  });

  it("collapses a cause whose message is its wrapper's whole message", () => {
    expect(formatErrorChain(new Error("boom", { cause: new Error("boom") }))).toBe("boom");
  });

  it(
    "captures the cause chain from a real undici fetch() network failure",
    async () => {
      // A loopback port nothing listens on: the check refuses every host
      // off the loopback (board task 4c08560c), and a refused connection
      // is a network-layer failure undici wraps like any other.
      const port = await closedPort();
      let captured: string | undefined;
      try {
        await fetch(`http://127.0.0.1:${String(port)}/`);
      } catch (err: unknown) {
        captured = formatErrorChain(err);
      }
      if (captured === undefined) {
        throw new Error(`expected fetch() to closed port ${String(port)} to reject, got an answer`);
      }
      // undici wraps every network-layer failure in
      // TypeError("fetch failed", { cause: <real reason> }), and the
      // helper joins the two layers with its separator.
      expect(captured).toBe(`fetch failed: connect ECONNREFUSED 127.0.0.1:${String(port)}`);
    },
    20_000,
  );
});
