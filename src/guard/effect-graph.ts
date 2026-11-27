/**
 * Static analysis guard — where a function's calls lead.
 *
 * Both effect rules (board task c96e8791) ask what a function does to
 * the world, and a function rarely calls ``spawn`` itself. So a reach
 * follows two kinds of call:
 *
 *   * a bare-name call to a function defined in the same module, or
 *     imported by name from a relative specifier (always the same
 *     package), through re-exports;
 *   * with ``throughModules``, ``ns.fn(...)`` where ``ns`` is a
 *     namespace import from a relative specifier: statically resolvable,
 *     unlike ``obj.method(...)``. The seam rule does not follow these;
 *     the state-change rule does.
 *
 * Inside a function only CALLS reach a primitive: a local alias
 * (``const run = spawn`` or ``fetch.bind(globalThis)``) followed by
 * ``run(...)`` is a call of it, and a bare reference is not, since every
 * hooks reset rebinds the real implementations and acts on nothing. The
 * Python guard's ``effect_graph.py`` and API's ``libs/monorepo_guards``
 * (board task cc7222ca) follow the same calls.
 */

import ts from "typescript";

import { effectKind } from "./effect-primitives.js";
import {
  descendants,
  functionName,
  nameChain,
  resolveCallee,
  resolveName,
} from "./effect-modules.js";
import type { ImportBinding, PackageIndex, TsModule } from "./effect-modules.js";

/** A primitive a function reaches, and the calls that lead there. */
export interface Effect {
  /** ``process``, ``network``, ``ssh``, ``file swap``, ``service`` or ``hooks``. */
  readonly kind: string;
  /** The function names walked, ending at the primitive or hooks call. */
  readonly chain: readonly string[];
}

/**
 * Every call or ``new`` expression under a node.
 *
 * Args:
 *   node: The root.
 *
 * Returns:
 *   Each one, in pre-order.
 */
export function callsUnder(node: ts.Node): readonly (ts.CallExpression | ts.NewExpression)[] {
  return descendants(node).filter(
    (child): child is ts.CallExpression | ts.NewExpression =>
      ts.isCallExpression(child) || ts.isNewExpression(child),
  );
}

/**
 * Whether a node is a function value bound as an object-literal member.
 *
 * Args:
 *   node: Any node.
 *
 * Returns:
 *   True for a method of an object literal, or a function or arrow that
 *   is a property's value.
 */
function isMemberFunction(node: ts.Node): boolean {
  if (ts.isMethodDeclaration(node)) {
    return ts.isObjectLiteralExpression(node.parent);
  }
  return (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
    ts.isPropertyAssignment(node.parent);
}

/**
 * Every call a function's own walk reads.
 *
 * A function value bound as an object-literal member is left out: a
 * factory returning ``{ kill: (pid) => process.kill(pid) }`` kills
 * nothing, and the member is a seam of its own, read by its own walk.
 * Every other nested function, a promise executor or a ``then``
 * callback, is read, since effects routinely sit in them.
 *
 * Args:
 *   fn: The function.
 *
 * Returns:
 *   Its calls and ``new`` expressions, in walk order.
 */
export function ownCalls(fn: ts.FunctionLikeDeclaration): readonly (ts.CallExpression | ts.NewExpression)[] {
  const found: (ts.CallExpression | ts.NewExpression)[] = [];
  const visit = (node: ts.Node): void => {
    if (isMemberFunction(node)) {
      return;
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn, visit);
  return found;
}

/**
 * The primitive a bound value names directly, if it names one.
 *
 * Args:
 *   value: A bound expression: ``spawn``, ``globalThis.fetch`` or
 *     ``fetch.bind(globalThis)``.
 *   module: The module it sits in.
 *
 * Returns:
 *   ``[effect kind, resolved primitive]``, or ``undefined``.
 */
export function primitiveOf(
  value: ts.Expression,
  module: TsModule,
): readonly [string, string] | undefined {
  const unbound =
    ts.isCallExpression(value) &&
    ts.isPropertyAccessExpression(value.expression) &&
    value.expression.name.text === "bind"
      ? value.expression.expression
      : value;
  const dotted = resolveCallee(unbound, module);
  const kind = dotted === undefined ? undefined : effectKind(dotted);
  return dotted === undefined || kind === undefined ? undefined : [kind, dotted];
}

/**
 * The first-party function an import binding names, through re-exports.
 *
 * Args:
 *   index: The package.
 *   binding: A binding, or ``undefined``.
 *
 * Returns:
 *   The declaring module and the function, or ``undefined``.
 */
export function importedFunction(
  index: PackageIndex,
  binding: ImportBinding | undefined,
): readonly [TsModule, ts.FunctionLikeDeclaration] | undefined {
  const resolved = binding === undefined ? undefined : resolveName(index, binding);
  const fn = resolved?.[0].functions.get(resolved[1]);
  return resolved === undefined || fn === undefined ? undefined : [resolved[0], fn];
}

/**
 * The function one call leads to, when the graph follows it.
 *
 * Args:
 *   index: The package.
 *   module: The module the call sits in.
 *   call: The call.
 *   throughModules: Whether ``ns.fn(...)`` on a relative namespace import
 *     is followed.
 *
 * Returns:
 *   The callee and its module, else ``undefined``.
 */
export function followed(
  index: PackageIndex,
  module: TsModule,
  call: ts.CallExpression | ts.NewExpression,
  throughModules: boolean,
): readonly [TsModule, ts.FunctionLikeDeclaration] | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) {
    const local = module.functions.get(callee.text);
    return local !== undefined
      ? [module, local]
      : importedFunction(index, module.imports.get(callee.text));
  }
  if (
    !throughModules ||
    !ts.isPropertyAccessExpression(callee) ||
    !ts.isIdentifier(callee.expression)
  ) {
    return undefined;
  }
  const binding = module.imports.get(callee.expression.text);
  if (binding?.imported !== "*") {
    return undefined;
  }
  return importedFunction(index, { ...binding, imported: callee.name.text });
}

/**
 * The first call a function makes through a hooks object to an effect seam.
 *
 * A read through a hooks object (``hooks.readText``) changes nothing, so
 * the called name must be one an effect seam of the package is exposed by.
 *
 * Args:
 *   fn: The function.
 *   effectNames: The names the package's effect seams are exposed by.
 *
 * Returns:
 *   The call spelled dotted, or ``undefined``.
 */
export function hooksCall(
  fn: ts.FunctionLikeDeclaration,
  effectNames: ReadonlySet<string>,
): string | undefined {
  for (const call of ownCalls(fn)) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee) || !effectNames.has(callee.name.text)) {
      continue;
    }
    const receiver = ts.isCallExpression(callee.expression)
      ? callee.expression.expression
      : callee.expression;
    const spelled = nameChain(receiver)?.join(".");
    if (spelled?.toLowerCase().includes("hooks") === true) {
      return `${spelled}.${callee.name.text}`;
    }
  }
  return undefined;
}

/**
 * Local names a function binds to a primitive.
 *
 * Args:
 *   module: The module defining it.
 *   fn: The function.
 *
 * Returns:
 *   Local name to resolved primitive.
 */
function primitiveAliases(
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const node of descendants(fn)) {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) {
      continue;
    }
    const primitive = node.initializer === undefined ? undefined : primitiveOf(node.initializer, module);
    if (primitive !== undefined) {
      found.set(node.name.text, primitive[1]);
    }
  }
  return found;
}

/**
 * The first primitive a function's own body calls.
 *
 * Args:
 *   module: The module defining it.
 *   fn: The function.
 *
 * Returns:
 *   The kind and the resolved primitive, or ``undefined``.
 */
function directEffect(
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
): readonly [string, string] | undefined {
  const aliases = primitiveAliases(module, fn);
  for (const call of ownCalls(fn)) {
    // ``fetch.bind(globalThis)`` binds and calls nothing; the alias it
    // makes is a call only where it is called (``call``/``apply`` do call).
    if (ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === "bind") {
      continue;
    }
    const alias = ts.isIdentifier(call.expression) ? aliases.get(call.expression.text) : undefined;
    const callee = alias ?? resolveCallee(call.expression, module);
    const kind = callee === undefined ? undefined : effectKind(callee);
    if (callee !== undefined && kind !== undefined) {
      return [kind, callee];
    }
  }
  return undefined;
}

/**
 * The first effect a function reaches, breadth first.
 *
 * Args:
 *   index: The package.
 *   module: The module defining it.
 *   fn: Where the walk starts.
 *   effectNames: Names whose hooks call counts as an effect, or empty.
 *   throughModules: Whether ``ns.fn(...)`` calls are followed.
 *
 * Returns:
 *   The effect, or ``undefined`` when nothing the graph follows reaches
 *   one.
 */
export function reachEffect(
  index: PackageIndex,
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
  effectNames: ReadonlySet<string>,
  throughModules: boolean,
): Effect | undefined {
  const frontier: [TsModule, ts.FunctionLikeDeclaration, readonly string[]][] = [[module, fn, []]];
  const seen = new Set<ts.Node>();
  for (let item = frontier.shift(); item !== undefined; item = frontier.shift()) {
    const [owner, node, trail] = item;
    if (seen.has(node)) {
      continue;
    }
    seen.add(node);
    const here = [...trail, functionName(node) ?? "function"];
    const direct = directEffect(owner, node);
    if (direct !== undefined) {
      return { kind: direct[0], chain: [...here, direct[1]] };
    }
    const hooked = hooksCall(node, effectNames);
    if (hooked !== undefined) {
      return { kind: "hooks", chain: [...here, hooked] };
    }
    for (const call of ownCalls(node)) {
      const next = followed(index, owner, call, throughModules);
      if (next !== undefined) {
        frontier.push([next[0], next[1], here]);
      }
    }
  }
  return undefined;
}

/**
 * A function and every function the state-change graph follows from it.
 *
 * Args:
 *   index: The package.
 *   module: The module defining it.
 *   fn: Where the walk starts.
 *
 * Returns:
 *   Each reached function once with its module, the start first.
 */
export function reachable(
  index: PackageIndex,
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
): readonly (readonly [TsModule, ts.FunctionLikeDeclaration])[] {
  const found: (readonly [TsModule, ts.FunctionLikeDeclaration])[] = [];
  const pending: (readonly [TsModule, ts.FunctionLikeDeclaration])[] = [[module, fn]];
  const seen = new Set<ts.Node>();
  for (let item = pending.shift(); item !== undefined; item = pending.shift()) {
    if (seen.has(item[1])) {
      continue;
    }
    seen.add(item[1]);
    found.push(item);
    for (const call of ownCalls(item[1])) {
      const next = followed(index, item[0], call, true);
      if (next !== undefined) {
        pending.push(next);
      }
    }
  }
  return found;
}
