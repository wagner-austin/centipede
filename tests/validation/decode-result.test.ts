/**
 * The decode-result pattern — try* accessors that return a typed
 * result instead of throwing, for 400-vs-500 input validation.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  decodeErr,
  decodeOk,
  tryAsync,
  tryBigIntCount,
  tryBoolean,
  tryCompileRegex,
  tryNumber,
  tryParseJson,
  tryRecord,
  tryString,
  trySync,
} from "../../src/validation/index.js";
import type {
  DecodeErr,
  DecodeOk,
} from "../../src/validation/index.js";

describe("decodeOk / decodeErr", () => {
  it("decodeOk wraps value with ok=true", () => {
    const r = decodeOk("hello");
    expect(r.ok).toBe(true);
    expect(r.value).toBe("hello");
  });

  it("decodeErr wraps message with ok=false", () => {
    const r = decodeErr("nope");
    expect(r.ok).toBe(false);
    expect(r.error).toBe("nope");
  });

  it("ok and error fields discriminate cleanly via the tag", () => {
    // Annotate the variable with the union type at declaration so the
    // discriminator narrowing is exercised — no cast.
    const r: DecodeOk<number> | DecodeErr = decodeOk(42);
    if (r.ok) {
      expect(r.value).toBe(42);
    } else {
      expect.fail("expected ok branch");
    }
  });
});

describe("tryRecord", () => {
  it("returns ok for plain objects", () => {
    const obj = { a: 1 };
    const r = tryRecord(obj, "body");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe(obj);
    }
  });

  it("returns err for null", () => {
    const r = tryRecord(null, "body");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("body must be a JSON object");
    }
  });

  it("returns err for arrays", () => {
    const r = tryRecord([1, 2], "body");
    expect(r.ok).toBe(false);
  });

  it("returns err for primitives", () => {
    const r = tryRecord("hello", "body");
    expect(r.ok).toBe(false);
  });
});

describe("tryString", () => {
  it("returns ok for strings", () => {
    const r = tryString("hi", "field");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe("hi");
    }
  });

  it("returns err for non-strings", () => {
    const r = tryString(42, "field");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("field must be a string");
      expect(r.error).toContain("number");
    }
  });

  it("returns err for null and undefined", () => {
    expect(tryString(null, "field").ok).toBe(false);
    expect(tryString(undefined, "field").ok).toBe(false);
  });
});

describe("tryNumber", () => {
  it("returns ok for finite numbers", () => {
    const r = tryNumber(42, "field");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe(42);
    }
  });

  it("returns ok for zero and negatives", () => {
    expect(tryNumber(0, "field").ok).toBe(true);
    expect(tryNumber(-3.14, "field").ok).toBe(true);
  });

  it("returns err for NaN", () => {
    const r = tryNumber(Number.NaN, "field");
    expect(r.ok).toBe(false);
  });

  it("returns err for non-numbers", () => {
    expect(tryNumber("42", "field").ok).toBe(false);
    expect(tryNumber(null, "field").ok).toBe(false);
    expect(tryNumber(undefined, "field").ok).toBe(false);
  });
});

describe("tryBigIntCount", () => {
  it("returns ok with the parsed number for valid number inputs", () => {
    const r0 = tryBigIntCount(0, "count");
    expect(r0.ok).toBe(true);
    if (r0.ok) {
      expect(r0.value).toBe(0);
    }
    const r42 = tryBigIntCount(42, "count");
    expect(r42.ok).toBe(true);
    if (r42.ok) {
      expect(r42.value).toBe(42);
    }
  });

  it("returns ok with the parsed number for valid string inputs", () => {
    const r0 = tryBigIntCount("0", "count");
    expect(r0.ok).toBe(true);
    if (r0.ok) {
      expect(r0.value).toBe(0);
    }
    const rMax = tryBigIntCount("9007199254740991", "count");
    expect(rMax.ok).toBe(true);
    if (rMax.ok) {
      expect(rMax.value).toBe(Number.MAX_SAFE_INTEGER);
    }
  });

  it("returns err with a message for invalid number inputs", () => {
    const rNeg = tryBigIntCount(-1, "count");
    expect(rNeg.ok).toBe(false);
    if (!rNeg.ok) {
      expect(rNeg.error).toContain("count must be a non-negative safe integer");
    }
  });

  it("returns err with a message for invalid string inputs", () => {
    const r = tryBigIntCount("abc", "count");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("count must be a non-negative integer string");
    }
  });

  it("returns err for strings exceeding MAX_SAFE_INTEGER", () => {
    const r = tryBigIntCount("9007199254740993", "count");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("count exceeds Number.MAX_SAFE_INTEGER");
    }
  });

  it("returns err for non-string-non-number types", () => {
    const r = tryBigIntCount(null, "count");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("count must be a string or number");
    }
  });
});

describe("tryBoolean", () => {
  it("returns ok for true and false", () => {
    expect(tryBoolean(true, "field").ok).toBe(true);
    expect(tryBoolean(false, "field").ok).toBe(true);
  });

  it("returns err for non-booleans", () => {
    const r = tryBoolean("true", "field");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("field must be a boolean");
      expect(r.error).toContain("string");
    }
  });

  it("returns err for null and undefined", () => {
    expect(tryBoolean(null, "field").ok).toBe(false);
    expect(tryBoolean(undefined, "field").ok).toBe(false);
  });
});

describe("tryCompileRegex", () => {
  it("returns ok for valid regex", () => {
    const r = tryCompileRegex("\\.pdf$", "linkPattern");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.test("foo.pdf")).toBe(true);
      expect(r.value.test("foo.html")).toBe(false);
    }
  });

  it("returns ok for empty pattern (matches everything)", () => {
    const r = tryCompileRegex("", "linkPattern");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.test("anything")).toBe(true);
    }
  });

  it("returns err for unclosed group", () => {
    const r = tryCompileRegex("(", "linkPattern");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("linkPattern is not a valid regex");
    }
  });

  it("returns err for unclosed character class", () => {
    const r = tryCompileRegex("[abc", "linkPattern");
    expect(r.ok).toBe(false);
  });
});

describe("tryParseJson", () => {
  it("returns ok with the parsed object", () => {
    const r = tryParseJson('{"a":1,"b":"x"}', "payload");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toEqual({ a: 1, b: "x" });
    }
  });

  it("returns ok with parsed array", () => {
    const r = tryParseJson("[1,2,3]", "payload");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toEqual([1, 2, 3]);
    }
  });

  it("returns ok with parsed primitive", () => {
    const r = tryParseJson("42", "payload");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBe(42);
    }
  });

  it("returns ok with parsed null", () => {
    const r = tryParseJson("null", "payload");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBeNull();
    }
  });

  it("returns err for malformed JSON (truncated object)", () => {
    const r = tryParseJson('{"a":', "payload");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("payload is not valid JSON");
    }
  });

  it("returns err for empty string", () => {
    const r = tryParseJson("", "payload");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("payload is not valid JSON");
    }
  });

  it("returns err for unquoted identifier", () => {
    const r = tryParseJson("{a:1}", "payload");
    expect(r.ok).toBe(false);
  });

  it("returns err for trailing comma", () => {
    const r = tryParseJson('{"a":1,}', "payload");
    expect(r.ok).toBe(false);
  });

  it("includes the field label in the error", () => {
    const r = tryParseJson("not json", "rotation event payload");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("rotation event payload");
    }
  });
});

describe("trySync", () => {
  it("returns ok with the value when fn returns", () => {
    const r: DecodeOk<number> | DecodeErr = trySync(() => 42);
    expect(r).toEqual({ ok: true, value: 42 });
  });

  it("returns err with the formatted message when fn throws an Error", () => {
    const r = trySync<number>(() => {
      throw new Error("boom");
    });
    expect(r).toEqual({ ok: false, error: "boom" });
  });

  it("walks the cause chain via formatErrorChain", () => {
    const r = trySync<number>(() => {
      throw new Error("outer", { cause: new Error("inner") });
    });
    expect(r).toEqual({ ok: false, error: "outer: inner" });
  });

  it("stringifies non-Error throws", () => {
    const r = trySync<number>(() => {
      throw "scalar reject";
    });
    expect(r).toEqual({ ok: false, error: "scalar reject" });
  });
});

describe("tryAsync", () => {
  it("returns ok with the resolved value", async () => {
    const r = await tryAsync(async () => "result");
    expect(r).toEqual({ ok: true, value: "result" });
  });

  it("returns err with the formatted message when fn rejects with Error", async () => {
    const r = await tryAsync<number>(async () => {
      throw new Error("fetch failed", { cause: new Error("ECONNREFUSED 127.0.0.1:5432") });
    });
    expect(r).toEqual({
      ok: false,
      error: "fetch failed: ECONNREFUSED 127.0.0.1:5432",
    });
  });

  it("stringifies non-Error rejections", async () => {
    const r = await tryAsync<number>(async () => {
      throw 7;
    });
    expect(r).toEqual({ ok: false, error: "7" });
  });

  it("propagates the resolved type through generics", async () => {
    const r = await tryAsync(async (): Promise<{ readonly id: string }> => ({ id: "x" }));
    expect(r).toEqual({ ok: true, value: { id: "x" } });
  });
});

/** A typed refusal, as a board writer throws one. */
class CodedRefusal extends Error {
  readonly code = "TASK_NOT_OWNER";
}

describe("the cause a try helper keeps (board task d4f2a874)", () => {
  it("is the very value tryAsync caught, so a typed code survives the boundary", async () => {
    const thrown = new CodedRefusal("TASK_NOT_OWNER: held by someone else");
    const r = await tryAsync<number>(() => Promise.reject(thrown));
    if (r.ok) {
      throw new Error("expected a failure");
    }
    expect(r.cause).toBe(thrown);
    expect(r.error).toBe("TASK_NOT_OWNER: held by someone else");
  });

  it("is the very value trySync caught, a non-Error included", () => {
    const thrown = new CodedRefusal("TASK_NOT_OWNER: held");
    const r = trySync<number>(() => {
      throw thrown;
    });
    expect(r.ok ? undefined : r.cause).toBe(thrown);
    const scalar = trySync<number>(() => {
      throw 7;
    });
    expect(scalar.ok ? undefined : scalar.cause).toBe(7);
  });

  it("is non-enumerable, so equality, spreads and JSON read a failure by ok and error alone", async () => {
    const r = await tryAsync<number>(() => Promise.reject(new Error("boom")));
    expect(Object.keys(r)).toEqual(["ok", "error"]);
    expect(JSON.stringify(r)).toBe('{"ok":false,"error":"boom"}');
    expect({ ...r }).toStrictEqual({ ok: false, error: "boom" });
    expect(Object.getOwnPropertyDescriptor(r, "cause")?.enumerable).toBe(false);
  });

  it("is absent from a failure decodeErr describes, which caught nothing", () => {
    const r = decodeErr("count must be a number");
    expect("cause" in r).toBe(false);
    expect(r).toStrictEqual({ ok: false, error: "count must be a number" });
  });
});
