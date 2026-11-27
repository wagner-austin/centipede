/**
 * Static analysis guard — which kinds of failure a test body exercises
 * (board task c96e8791).
 *
 * The ``effect-seam-twin`` rule asks that one real test of every effect
 * seam drives THAT seam into failure. A node of a test body marks a
 * failure, and the effect kinds it counts for, when it:
 *
 *   * names a timeout, a kill, a refused connection, a database error or
 *     an OS error of a swap (:data:`FAILURE_NAMES_BY_KIND`), as an
 *     identifier, a property, a string key, or a word of a string or a
 *     regular expression (``"connect ECONNREFUSED"``);
 *   * calls a function whose name carries ``kill`` or ``terminate`` as a
 *     word (``child.kill()``, ``nodeTerminateProcess(pid)``): a process
 *     failure, and a file-swap failure too, since a swap killed mid-way is
 *     the harness gate's own defect (board task 5895c980);
 *   * states an exit status that is nonzero, or carries an inline child
 *     script that exits nonzero (a process failure);
 *   * states an HTTP status of 400 or above, or carries a client's
 *     no-answer text (``fetch failed``) (a network failure);
 *   * states a WebSocket close ``code`` equal to an abnormal-closure code
 *     (:data:`ABNORMAL_CLOSE_CODES`, 1006 for a refused connection): a
 *     network failure as well as a nonzero code, because a browser socket
 *     names no error and reports its failure only that way.
 *
 * A status is "stated" by a comparison or by an object-literal property
 * (``{ status: 502 }``, as an expected value or a fake server's answer).
 *
 * Comparisons are read with ``===``/``!==``/``>``/``>=`` and with
 * ``expect(...).toBe(...)``, ``.toEqual``, ``.toStrictEqual`` and their
 * ``.not`` forms. A bare ``toThrow`` marks nothing: throwing on bad input
 * is not a timeout, an exit or a kill. The Python guard's
 * ``effect_failure.py`` and API's ``libs/monorepo_guards`` read the same.
 */

import ts from "typescript";

import {
  ABNORMAL_CLOSE_CODES,
  CLOSE_FAILURE,
  EXIT_ATTRIBUTES,
  EXIT_STATUS_CEILING,
  FAILURE_CALLS,
  FAILURE_STATUS_FLOOR,
  FAILURE_TEXT,
  KILL_FAILURE,
  NETWORK_FAILURE,
  NETWORK_TEXT,
  PROCESS_FAILURE,
  STATUS_ATTRIBUTES,
  failureKindsOfName,
  nameTokens,
} from "./effect-primitives.js";
import { nameChain } from "./effect-modules.js";

/** The member a WebSocket close event carries its code in. */
const CLOSE_CODE_MEMBER = "code";

/** Calls that pin a value: ``expect(x).toBe(3)``. */
const MATCHERS: ReadonlySet<string> = new Set(["toBe", "toEqual", "toStrictEqual"]);

/** No failure. */
const NONE: ReadonlySet<string> = new Set();

/** The operator tokens the table reads, and the comparison each makes. */
const COMPARISONS: ReadonlyMap<ts.SyntaxKind, "eq" | "ne" | "gt" | "ge"> = new Map([
  [ts.SyntaxKind.EqualsEqualsEqualsToken, "eq"],
  [ts.SyntaxKind.EqualsEqualsToken, "eq"],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, "ne"],
  [ts.SyntaxKind.ExclamationEqualsToken, "ne"],
  [ts.SyntaxKind.GreaterThanToken, "gt"],
  [ts.SyntaxKind.GreaterThanEqualsToken, "ge"],
]);

/**
 * The member a read names: a property, or a string element key.
 *
 * Args:
 *   node: Any node.
 *
 * Returns:
 *   ``code`` for ``x.code`` and ``x["code"]``, else ``undefined``.
 */
export function readKey(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/**
 * The failure kinds a comparison of a key read to a number asserts.
 *
 * The same table as the Python guard: an exit status ``== N`` with N
 * nonzero, or ``!= 0`` or ``> 0``, is a process failure; an HTTP status
 * ``== N`` or ``>= N`` with N at least 400 is a network failure. Beside
 * it, TypeScript only: a ``code`` ``== N`` with N an abnormal WebSocket
 * close is a network failure too (:data:`CLOSE_FAILURE`).
 *
 * Args:
 *   key: The member read.
 *   value: The number it is compared to.
 *   op: ``eq`` for ``===``/``==``/``toBe``, ``ne`` for
 *     ``!==``/``!=``/``not.toBe``, ``gt`` for ``>``, ``ge`` for ``>=``.
 *
 * Returns:
 *   The kinds, empty for no failure. A ``status`` read the exit way below
 *   :data:`EXIT_STATUS_CEILING` is a child's exit as Node reports it
 *   (``spawnSync(...).status``), so a process failure.
 */
function comparisonKinds(key: string, value: number, op: "eq" | "ne" | "gt" | "ge"): ReadonlySet<string> {
  const nonzero = op === "eq" ? value !== 0 : (op === "ne" || op === "gt") && value === 0;
  if (key === CLOSE_CODE_MEMBER && op === "eq" && ABNORMAL_CLOSE_CODES.has(value)) {
    return CLOSE_FAILURE;
  }
  if (EXIT_ATTRIBUTES.has(key)) {
    return nonzero ? PROCESS_FAILURE : NONE;
  }
  if (!STATUS_ATTRIBUTES.has(key)) {
    return NONE;
  }
  if ((op === "eq" || op === "ge") && value >= FAILURE_STATUS_FLOOR) {
    return NETWORK_FAILURE;
  }
  return nonzero && value < EXIT_STATUS_CEILING ? PROCESS_FAILURE : NONE;
}

/**
 * The number a numeric literal spells.
 *
 * Args:
 *   node: An expression, or nothing.
 *
 * Returns:
 *   Its value, or ``undefined``.
 */
function numberOf(node: ts.Node | undefined): number | undefined {
  return node !== undefined && ts.isNumericLiteral(node) ? Number(node.text) : undefined;
}

/**
 * The failure kinds a binary comparison asserts.
 *
 * Args:
 *   node: A binary expression.
 *
 * Returns:
 *   The kinds for ``r.exitCode === 3``, ``r["code"] !== 0`` or
 *   ``r.status >= 500``; empty otherwise.
 */
function binaryKinds(node: ts.BinaryExpression): ReadonlySet<string> {
  const key = readKey(node.left);
  const value = numberOf(node.right);
  const op = COMPARISONS.get(node.operatorToken.kind);
  return key === undefined || value === undefined || op === undefined
    ? NONE
    : comparisonKinds(key, value, op);
}

/**
 * The failure kinds a matcher call asserts.
 *
 * Args:
 *   node: A call expression.
 *
 * Returns:
 *   The kinds for ``expect(r.exitCode).toBe(1)`` or
 *   ``expect(r.code).not.toBe(0)``; empty otherwise.
 */
function matcherKinds(node: ts.CallExpression): ReadonlySet<string> {
  const matcher = node.expression;
  if (!ts.isPropertyAccessExpression(matcher) || !MATCHERS.has(matcher.name.text)) {
    return NONE;
  }
  const inner = matcher.expression;
  const negated = ts.isPropertyAccessExpression(inner) && inner.name.text === "not";
  const subject = ts.isPropertyAccessExpression(inner) && negated ? inner.expression : inner;
  const isExpect =
    ts.isCallExpression(subject) && nameChain(subject.expression)?.join(".") === "expect";
  const read = isExpect ? subject.arguments[0] : undefined;
  const key = read === undefined ? undefined : readKey(read);
  const value = numberOf(node.arguments[0]);
  return key === undefined || value === undefined
    ? NONE
    : comparisonKinds(key, value, negated ? "ne" : "eq");
}

/**
 * The failure kinds a name counts for, a kill call's included.
 *
 * Args:
 *   name: An identifier, property or string key.
 *
 * Returns:
 *   The kinds.
 */
function nameKinds(name: string): ReadonlySet<string> {
  return new Set([...failureKindsOfName(name), ...(FAILURE_CALLS.has(name) ? KILL_FAILURE : NONE)]);
}

/**
 * The effect kinds one node of a test body marks a failure for.
 *
 * Args:
 *   node: Any node of a test body.
 *
 * Returns:
 *   The kinds, empty when the node marks no failure.
 */
export function failureKinds(node: ts.Node): ReadonlySet<string> {
  if (ts.isIdentifier(node)) {
    return nameKinds(node.text);
  }
  if (
    ts.isStringLiteralLike(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node) ||
    ts.isRegularExpressionLiteral(node)
  ) {
    return textKinds(node.text);
  }
  const key = ts.isElementAccessExpression(node) ? readKey(node) : undefined;
  if (key !== undefined) {
    return nameKinds(key);
  }
  if (ts.isBinaryExpression(node)) {
    return binaryKinds(node);
  }
  if (ts.isPropertyAssignment(node)) {
    return propertyKinds(node);
  }
  return ts.isCallExpression(node)
    ? new Set([...matcherKinds(node), ...killKinds(node)])
    : NONE;
}

/**
 * The failure kinds a string, template part or regular expression spells.
 *
 * Args:
 *   text: Its text.
 *
 * Returns:
 *   The kinds of every failure name among its words (``"connect
 *   ECONNREFUSED 127.0.0.1:1"``), a process failure for an inline script
 *   that exits nonzero, and a network failure for :data:`NETWORK_TEXT`.
 */
function textKinds(text: string): ReadonlySet<string> {
  const words = text.match(/\w+/g) ?? [];
  return new Set([
    ...words.flatMap((word) => [...failureKindsOfName(word)]),
    ...(FAILURE_TEXT.test(text) ? PROCESS_FAILURE : NONE),
    ...(NETWORK_TEXT.test(text) ? NETWORK_FAILURE : NONE),
  ]);
}

/**
 * The failure kinds an object-literal property states.
 *
 * Args:
 *   node: A property assignment.
 *
 * Returns:
 *   The kinds for ``{ status: 502 }`` or ``{ exitCode: 3 }``, as an
 *   expected value or a fake server's answer; empty otherwise.
 */
function propertyKinds(node: ts.PropertyAssignment): ReadonlySet<string> {
  const value = numberOf(node.initializer);
  const name = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : undefined;
  return name === undefined || value === undefined ? NONE : comparisonKinds(name, value, "eq");
}

/**
 * The failure kind a call ending a process carries in its own name.
 *
 * Args:
 *   node: A call.
 *
 * Returns:
 *   :data:`KILL_FAILURE` for ``nodeTerminateProcess(pid)`` or
 *   ``killTree(pid)``, whose name carries ``kill`` or ``terminate`` as a
 *   word; empty otherwise.
 */
function killKinds(node: ts.CallExpression): ReadonlySet<string> {
  const chain = nameChain(node.expression);
  const last = chain?.[chain.length - 1] ?? "";
  return nameTokens(last).some((word) => FAILURE_CALLS.has(word)) ? KILL_FAILURE : NONE;
}
