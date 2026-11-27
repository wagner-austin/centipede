/**
 * Tests for guard/catch-arms.ts — the block-aware silent-catch
 * analyzer that replaced ``no-try-catch-in-core`` and its 40-entry
 * basename allow-list.
 */

import { describe, it, expect } from "vitest";

import {
  SILENT_CATCH_MESSAGE,
  SILENT_CATCH_RULE,
  armPreservesError,
  checkSilentCatches,
  findCatchArms,
} from "../../src/guard/catch-arms.js";
import type { CatchArm } from "../../src/guard/catch-arms.js";

// ---------------------------------------------------------------------------
// findCatchArms
// ---------------------------------------------------------------------------

describe("findCatchArms", () => {
  it("captures the binding name and body", () => {
    const arms = findCatchArms("try { a(); } catch (err) { log(err); }");
    expect(arms.map((a) => a.binding)).toEqual(["err"]);
    expect(arms[0]?.body).toBe(" log(err); ");
  });

  it("captures a bare catch with no binding", () => {
    const arms = findCatchArms("try { a(); } catch { b(); }");
    expect(arms.map((a) => a.binding)).toEqual([undefined]);
  });

  it("captures a typed binding", () => {
    const arms = findCatchArms("try { a(); } catch (err: unknown) { log(err); }");
    expect(arms.map((a) => a.binding)).toEqual(["err"]);
  });

  it("reports the 1-based line of the catch keyword", () => {
    const arms = findCatchArms("try {\n  a();\n} catch (e) { log(e); }");
    expect(arms.map((a) => a.line)).toEqual([3]);
  });

  it("finds every arm in source order", () => {
    const arms = findCatchArms(
      "try { a(); } catch (one) { x(one); } try { b(); } catch (two) { y(two); }",
    );
    expect(arms.map((a) => a.binding)).toEqual(["one", "two"]);
  });

  it("skips an arm whose braces never close", () => {
    expect(findCatchArms("try { a(); } catch (err) { log(err);")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// armPreservesError
// ---------------------------------------------------------------------------

describe("armPreservesError", () => {
  const arm = (
    body: string,
    binding: string | undefined = "err",
  ): CatchArm => ({
    binding,
    body,
    line: 1,
  });

  it("accepts a rethrow", () => {
    expect(armPreservesError(arm(" throw new Error('x'); "))).toBe(true);
  });

  it("accepts a return", () => {
    expect(armPreservesError(arm(" return { ok: false }; "))).toBe(true);
  });

  it("accepts a process exit", () => {
    expect(armPreservesError(arm(" proc.exit(1); "))).toBe(true);
  });

  it("accepts referencing the caught binding", () => {
    expect(armPreservesError(arm(" log(formatErrorChain(err)); "))).toBe(true);
  });

  it("rejects a bare catch that does nothing with the failure", () => {
    expect(armPreservesError(arm(" cleanup(); ", undefined))).toBe(false);
  });

  it("rejects a bound catch that never uses the binding", () => {
    expect(armPreservesError(arm(" cleanup(); "))).toBe(false);
  });

  it("does not count a binding that is only a prefix of another name", () => {
    expect(armPreservesError(arm(" errCount += 1; "))).toBe(false);
  });

  it("handles a dollar-prefixed binding without breaking the regex", () => {
    expect(armPreservesError(arm(" log($err); ", "$err"))).toBe(true);
    expect(armPreservesError(arm(" log(other); ", "$err"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// checkSilentCatches
// ---------------------------------------------------------------------------

describe("checkSilentCatches", () => {
  it("reports a catch that discards the error", () => {
    const violations = checkSilentCatches(
      "try {\n  risky();\n} catch (err) {\n  cleanup();\n}\n",
      "src/thing.ts",
    );
    expect(violations).toEqual([
      {
        file: "src/thing.ts",
        line: 3,
        rule: SILENT_CATCH_RULE,
        text: SILENT_CATCH_MESSAGE,
      },
    ]);
  });

  it("passes a containment boundary that logs through a template", () => {
    // The shape used by poller.ts, harness.ts and scheduler.ts. This
    // is the case a naive blanker reported as a violation.
    const violations = checkSilentCatches(
      "try {\n  await run();\n} catch (err: unknown) {\n" +
        "  log(`harness: ${formatErrorChain(err)}`);\n}\n",
      "src/harness.ts",
    );
    expect(violations).toEqual([]);
  });

  it("passes try/finally with no catch arm", () => {
    const violations = checkSilentCatches(
      "try {\n  use(client);\n} finally {\n  client.release();\n}\n",
      "src/pool.ts",
    );
    expect(violations).toEqual([]);
  });

  it("passes a typed translator that returns a result", () => {
    const violations = checkSilentCatches(
      "try {\n  return JSON.parse(raw);\n} catch {\n  return undefined;\n}\n",
      "src/decode.ts",
    );
    expect(violations).toEqual([]);
  });

  it("reports each offending arm separately", () => {
    const violations = checkSilentCatches(
      "try { a(); } catch (e) { noop(); }\ntry { b(); } catch { noop(); }\n",
      "src/two.ts",
    );
    expect(violations.map((v) => v.line)).toEqual([1, 2]);
  });

  it("is not fooled by the word throw inside a comment", () => {
    const violations = checkSilentCatches(
      "try {\n  a();\n} catch (err) {\n  // we could throw here\n  cleanup();\n}\n",
      "src/comment.ts",
    );
    expect(violations.map((v) => v.line)).toEqual([3]);
  });

  it("is not fooled by the word return inside a string", () => {
    const violations = checkSilentCatches(
      'try {\n  a();\n} catch (err) {\n  emit("return");\n}\n',
      "src/string.ts",
    );
    expect(violations.map((v) => v.line)).toEqual([3]);
  });
});
