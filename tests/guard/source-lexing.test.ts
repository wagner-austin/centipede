/**
 * Tests for guard/source-lexing.ts — separating code from comments and
 * string literals, shared by the silent-catch analyzer and the
 * description-drift check.
 */

import { describe, it, expect } from "vitest";

import { blankNonCode, matchBracket } from "../../src/guard/source-lexing.js";

describe("matchBracket", () => {
  it("finds the matching close brace", () => {
    expect(matchBracket("{ a { b } c }", 0)).toBe(12);
  });

  it("returns -1 when the block never closes", () => {
    expect(matchBracket("{ a { b }", 0)).toBe(-1);
  });

  it("closes a call across nested brackets of every kind", () => {
    // `(` is the case catch-arms never needed and description-drift
    // does: where a call's argument list ends.
    const source = "f(a, [b, { c: d(e) }], g)";
    expect(matchBracket(source, 1)).toBe(source.length - 1);
  });

  it("closes a square bracket", () => {
    expect(matchBracket("[ (a) ]", 0)).toBe(6);
  });
});

describe("blankNonCode", () => {
  it("blanks line comments but keeps the newline", () => {
    expect(blankNonCode("a; // throw\nb;")).toBe("a;         \nb;");
  });

  it("blanks block comments and preserves interior newlines", () => {
    expect(blankNonCode("a;/* x\ny */b;")).toBe("a;    \n    b;");
  });

  it("blanks double-quoted and single-quoted string contents", () => {
    expect(blankNonCode('const s = "throw";')).toBe("const s =        ;");
    expect(blankNonCode("const s = 'throw';")).toBe("const s =        ;");
  });

  it("blanks an escaped quote inside a string without ending it", () => {
    // The \" must not terminate the literal; `throw` stays blanked.
    expect(blankNonCode('x("a\\"throw")').includes("throw")).toBe(false);
  });

  it("keeps template substitutions, which are code", () => {
    const out = blankNonCode("log(`n=${format(err)}`);");
    expect(out).toContain("format(err)");
    expect(out).not.toContain("n=");
  });

  it("blanks an escape sequence inside a template literal", () => {
    expect(blankNonCode("`a\\`throw`").includes("throw")).toBe(false);
  });

  it("handles a template nested inside a substitution", () => {
    const out = blankNonCode("`a${ inner(`b${ deep(err) }c`) }d`");
    expect(out).toContain("deep(err)");
    expect(out).toContain("inner(");
    expect(out).not.toContain("d`");
  });

  it("keeps braces balanced across a substitution", () => {
    // The `${` and its `}` are blanked, so the outer block's braces
    // still match.
    const out = blankNonCode("{ log(`${x}`); }");
    const opens = [...out].filter((c) => c === "{").length;
    const closes = [...out].filter((c) => c === "}").length;
    expect([opens, closes]).toEqual([1, 1]);
  });

  it("keeps object braces inside a substitution", () => {
    const out = blankNonCode("`${ fn({ a: 1 }) }`");
    expect(out).toContain("fn({ a: 1 })");
  });

  it("preserves newlines inside a multi-line template literal", () => {
    // Line numbers in violations are computed from this output, so a
    // multi-line template must not collapse the lines after it.
    expect(blankNonCode("`a\nb`;")).toBe("  \n  ;");
  });

  it("preserves a newline inside an unterminated string literal", () => {
    // Not valid TypeScript, but the blanker runs before the compiler
    // and must not lose line alignment on a file that is mid-edit.
    expect(blankNonCode("'a\nb")).toBe("  \n ");
  });

  it("leaves ordinary code untouched", () => {
    expect(blankNonCode("if (a) { b(); }")).toBe("if (a) { b(); }");
  });

  it("blanks a regex literal holding both quote characters", () => {
    // The defect this fixes, in its own shape: onbase/agenda-item.ts
    // line 146 matches an href with a `["']` class, and with no regex
    // state the first of those quotes opened a string literal that ran
    // 140 lines, so every line of real code after it came back blanked
    // and the comment prose came back as code (board task 3fd64bc5).
    const source = [
      "const PATTERN = /href\\s*=\\s*[\"']javascript:/gi;",
      "function after(): number {",
      "  return 1;",
      "}",
    ].join("\n");
    const lines = blankNonCode(source).split("\n");
    expect(lines.slice(1)).toStrictEqual([
      "function after(): number {",
      "  return 1;",
      "}",
    ]);
  });

  it("does not let a slash inside a character class close the regex", () => {
    // Space runs are spelled with repeat() rather than typed: three of
    // these expectations were miscounted by hand on the first write,
    // and a miscounted run of spaces is invisible in a diff.
    expect(blankNonCode("const re = /[/]/; const k = 1;")).toBe(
      `const re = ${" ".repeat("/[/]/".length)}; const k = 1;`,
    );
  });

  it("does not let an escaped slash close the regex", () => {
    expect(blankNonCode("const re = /a\\/b/; const k = 1;")).toBe(
      `const re = ${" ".repeat("/a\\/b/".length)}; const k = 1;`,
    );
  });

  it("reads a slash after a value as division, not a literal", () => {
    // The expensive direction to get wrong: reading division as a
    // literal blanks everything up to the next slash in the file.
    expect(blankNonCode("const r = total / count;\nconst k = 2;")).toBe(
      "const r = total / count;\nconst k = 2;",
    );
  });

  it("reads a slash after a closing paren as division", () => {
    expect(blankNonCode("const r = (a + b) / c;")).toBe(
      "const r = (a + b) / c;",
    );
  });

  it("reads a slash after a closing BRACKET as division", () => {
    // The twin of the case above, and it was missing until the audit
    // of board task 3fd64bc5 looked for it: the closure claimed both
    // `)` and `]` were pinned and only `)` was. With no case here,
    // adding "]" to REGEX_PRECEDING_PUNCTUATION would read this line
    // as a regex literal, blank everything to the next slash in the
    // file, and nothing would go red -- which is the same shape as
    // the 140-line swallow the whole task was about.
    expect(blankNonCode("const r = counts[i] / total;")).toBe(
      "const r = counts[i] / total;",
    );
  });

  it("reads a slash after a keyword as a literal", () => {
    // `return` ends in a word character, so only the keyword set can
    // tell this from `total / count`.
    expect(blankNonCode('return /x"y/.test(s);')).toBe(
      `return${" ".repeat(' /x"y/'.length)}.test(s);`,
    );
  });

  it("reads a slash at the start of the file as a literal", () => {
    expect(blankNonCode('/a"b/.test(s);')).toBe(
      `${" ".repeat('/a"b/'.length)}.test(s);`,
    );
  });

  it("bounds a wrong guess to its own line", () => {
    // `=` says an expression may start, so this slash is read as a
    // literal opener. It is not one, and a regex cannot span lines, so
    // the newline ends it and the next line is still read as code.
    const lines = blankNonCode("x =/ 2\nconst after = 3;").split("\n");
    expect(lines).toStrictEqual(["x =   ", "const after = 3;"]);
  });

  it("reads a slash after a string literal as division", () => {
    // The literal-ended marker: without it the lexer would remember
    // whatever token preceded the string and could reopen a regex.
    expect(blankNonCode('const r = "a" / b;')).toBe(
      `const r =${" ".repeat(' "a" '.length)}/ b;`,
    );
  });

  it("reads a slash after a template literal as division", () => {
    expect(blankNonCode("const r = `a` / b;")).toBe(
      `const r =${" ".repeat(" `a` ".length)}/ b;`,
    );
  });

  it("sees a keyword through a comment that follows it", () => {
    // Blanked text is a gap, not a token, so the comment does not hide
    // the `return` from the slash after it.
    expect(blankNonCode('return /* c */ /x"/.test(s);')).toBe(
      `return${" ".repeat(' /* c */ /x"/'.length)}.test(s);`,
    );
  });

  it("returns exactly as many characters as it was given", () => {
    // The property the description-drift check depends on: structure
    // found in the blanked text is read back out of the ORIGINAL text
    // at the same offsets, so a single dropped or doubled character
    // would misread every literal after it.
    const source =
      "x(`a${ f(\"q\\\"\") }b`, 'c\\n', /* d */ e) // f\n+ \"g\"";
    expect(blankNonCode(source).length).toBe(source.length);
  });
});
