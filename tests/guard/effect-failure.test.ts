/**
 * Reading which kinds of failure a test body exercises (board task
 * c96e8791): one real test of every effect seam must drive THAT seam into
 * failure. Each case parses real test source and pins the kinds its nodes
 * mark: a failure name, a kill, a nonzero exit, an HTTP error status, or a
 * client's no-answer text.
 */

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { failureKinds, readKey } from "../../src/guard/effect-failure.js";
import { descendants } from "../../src/guard/effect-modules.js";

const PROCESS = ["process", "ssh"];
const KILL = ["file swap", "process", "ssh"];
const NETWORK = ["network", "ssh"];

/**
 * Every kind any node of some source marks, sorted.
 *
 * Args:
 *   source: Test source.
 *
 * Returns:
 *   The kinds.
 */
function marked(source: string): readonly string[] {
  const file = ts.createSourceFile("case.test.ts", source, ts.ScriptTarget.Latest, true);
  return [...new Set(descendants(file).flatMap((node) => [...failureKinds(node)]))].sort();
}

/**
 * The expression a one-statement source holds.
 *
 * Args:
 *   source: One expression statement.
 *
 * Returns:
 *   The expression.
 */
function expression(source: string): ts.Expression {
  const file = ts.createSourceFile("case.ts", source, ts.ScriptTarget.Latest, true);
  const statement = file.statements[0];
  if (statement === undefined || !ts.isExpressionStatement(statement)) {
    throw new Error(source);
  }
  return statement.expression;
}

describe("readKey", () => {
  it("reads a property and a string element key, nothing else", () => {
    expect(readKey(expression("r.exitCode"))).toBe("exitCode");
    expect(readKey(expression('r["exitCode"]'))).toBe("exitCode");
    expect(readKey(expression("r[0]"))).toBeUndefined();
    expect(readKey(expression("r"))).toBeUndefined();
  });
});

describe("failureKinds", () => {
  it.each([
    ["await expect(run()).rejects.toThrow(TimeoutError)", ["network", "process", "service", "ssh"]],
    ['expect(err.code).toBe("EACCES")', ["file swap"]],
    ['const e = { ["ETIMEDOUT"]: 1 }', ["network", "service", "ssh"]],
    ['const e = errors["ECONNRESET"]', NETWORK],
    ["child.kill()", KILL],
    ['process.kill(pid, "SIGKILL")', KILL],
    ["nodeTerminateProcess(pid)", KILL],
    ["killTree(pid)", KILL],
    ["recordKilled(pid)", []],
    ["make()()", []],
    ["expect(() => parse(x)).toThrow(TypeError)", []],
  ])("marks %s as %j", (source, kinds) => {
    expect(marked(source)).toEqual(kinds);
  });

  it.each([
    ["expect(r.exitCode === 3).toBe(true)", PROCESS],
    ["expect(r.code !== 0).toBe(true)", PROCESS],
    ["expect(r.code != 0).toBe(true)", PROCESS],
    ["expect(r.code == 2).toBe(true)", PROCESS],
    ["expect(r.exitCode > 0).toBe(true)", PROCESS],
    ["expect(r.exitCode === 0).toBe(true)", []],
    ["expect(r.exitCode !== 1).toBe(true)", []],
    ["expect(r.exitCode >= 1).toBe(true)", []],
    ["expect(r.status >= 500).toBe(true)", NETWORK],
    ["expect(r.statusCode === 404).toBe(true)", NETWORK],
    ["expect(r.status > 500).toBe(true)", []],
    ["expect(r.status === 200).toBe(true)", []],
    ["expect(r.status === 1).toBe(true)", PROCESS],
    ["expect(r.status !== 0).toBe(true)", PROCESS],
    ["expect(r.status === 0).toBe(true)", []],
    ["expect(r.status >= 1).toBe(true)", []],
    ["expect(r.other === 3).toBe(true)", []],
    ["expect(r.exitCode < 3).toBe(true)", []],
    ["expect(r.exitCode === n).toBe(true)", []],
    ["expect(f() === 3).toBe(true)", []],
  ])("reads the comparison %s", (source, kinds) => {
    expect(marked(source)).toEqual(kinds);
  });

  it.each([
    ["expect(r.exitCode).toBe(1)", PROCESS],
    ["expect(r.code).not.toBe(0)", PROCESS],
    ["expect(r.status).toEqual(503)", NETWORK],
    ["expect(closed.code).toBe(1006)", ["network", "process", "ssh"]],
    ["expect(closed.code).toBe(1011)", ["network", "process", "ssh"]],
    ["expect(closed.code).toBe(1000)", PROCESS],
    ["expect(closed.code).not.toBe(1006)", []],
    ["expect(closed.reason).toBe(1006)", []],
    ["expect(r.status).toStrictEqual(204)", []],
    ["expect(thrown.status).toBe(37)", PROCESS],
    ["expect(r.exitCode).toBe(n)", []],
    ["expect(r).toBe(1)", []],
    ["expect(compute()).toBe(1)", []],
    ["check(r.exitCode).toBe(1)", []],
    ["expect(r.exitCode).toBeGreaterThan(0)", []],
    ["toBe(1)", []],
  ])("reads the matcher %s", (source, kinds) => {
    expect(marked(source)).toEqual(kinds);
  });

  it.each([
    ["const answer = { status: 502 }", NETWORK],
    ['const answer = { "exitCode": 3 }', PROCESS],
    ["const answer = { status: 200 }", []],
    ["const answer = { status: code }", []],
    ["const answer = { [key]: 500 }", []],
  ])("reads the stated property in %s", (source, kinds) => {
    expect(marked(source)).toEqual(kinds);
  });

  it.each([
    ["const script = 'process.exit(3)'", PROCESS],
    ["const script = `process.exit(${code}) && exit 1`", PROCESS],
    ["const script = 'process.exit(0)'", []],
    ["expect(err.message).toMatch(/pg_dump exited 2/)", PROCESS],
    ["const message = 'installer exited with code 1'", PROCESS],
    ["const message = 'exit status 0'", []],
    ["await expect(run()).rejects.toThrow(/spawn pg_dump ENOENT/)", KILL],
    ["expect(message).toMatch(/fetch failed/)", NETWORK],
    ["const message = 'Connection refused by peer'", NETWORK],
    ["const message = 'connect ECONNREFUSED 127.0.0.1:1'", ["network", "service", "ssh"]],
    ["const message = `all ${'good'}`", []],
  ])("reads the text in %s", (source, kinds) => {
    expect(marked(source)).toEqual(kinds);
  });
});
