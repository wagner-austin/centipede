/**
 * Static analysis guard — which tests run a seam's real implementation,
 * and whether one of them fails it (board task c96e8791).
 *
 * WHICH TESTS ARE ITS REAL TWINS. An ``it``/``test`` callback runs the
 * implementation itself, and not a fake in its place, when it:
 *
 *   * names it, imported from the module that writes it or the hooks
 *     module that exposes it (directly, through a namespace import, or
 *     through an ``index.ts`` re-export);
 *   * reads a field of a real bundle (``createDefaultHooks().spawn``,
 *     ``defaultFilesystemHooks.readFile``, or a ``const`` bound to one);
 *   * hands a whole real bundle over (``setHooks(createDefaultHooks())``,
 *     ``setHooks({ ...createDefaultHooks(), spawn: fake })``), which
 *     installs every field it does not replace; or
 *   * calls a BINDER, the function that passes the real bundle to its
 *     ``set...Hooks`` (``installNodeDefaultHooks(dir)``).
 *
 * Reads and handovers count in the test and the same-file helpers it
 * calls; through a fixture (a ``beforeEach``/``afterEach`` callback, or a
 * helper imported from another test module) only a CALL counts, because
 * a teardown that reinstalls the defaults runs none of them. The failure
 * kinds a real test drives are :func:`failureKinds`, read in the test and
 * its same-file helpers only; a seam is failed by a real test whose kinds
 * include its own. The Python guard's
 * ``effect_twin.py`` and API's ``libs/monorepo_guards`` (board task
 * cc7222ca) read the same.
 */

import * as path from "path";
import ts from "typescript";

import { callsUnder, importedFunction } from "./effect-graph.js";
import { failureKinds } from "./effect-failure.js";
import {
  descendants,
  functionName,
  isFunctionNode,
  isTestPath,
  nameChain,
  resolveName,
} from "./effect-modules.js";
import type { PackageIndex, TsModule } from "./effect-modules.js";
import type { SeamCensus, TsSeam } from "./effect-seam-shapes.js";

/** One test that runs a seam's real implementation. */
export interface TwinRun {
  /** ``<path relative to the package>::<test title>``. */
  readonly test: string;
  /** The effect kinds the test drives into failure. */
  readonly failures: ReadonlySet<string>;
}

/** What one function of a test module does, before following calls. */
interface Facts {
  readonly referenced: ReadonlySet<number>;
  readonly called: ReadonlySet<number>;
  readonly failures: ReadonlySet<string>;
  readonly helpers: readonly ts.Node[];
  readonly fixtures: readonly ts.Node[];
}

/** Test-runner calls whose callback is a test. */
const TEST_CALLS: ReadonlySet<string> = new Set(["it", "test"]);

/** Test-runner calls whose callback runs around every test of the file. */
const SETUP_CALLS: ReadonlySet<string> = new Set([
  "beforeEach",
  "beforeAll",
  "afterEach",
  "afterAll",
]);

/**
 * Add a position to a keyed set.
 *
 * Args:
 *   map: The index.
 *   key: The key.
 *   position: The seam position.
 */
function addTo(map: Map<string, Set<number>>, key: string, position: number): void {
  map.set(key, (map.get(key) ?? new Set<number>()).add(position));
}

/** The names a test may reach each seam by. */
class SeamMaps {
  readonly byAttribute = new Map<string, Set<number>>();
  readonly byField = new Map<string, Set<number>>();
  readonly byBinder = new Map<string, Set<number>>();
  readonly byHooks = new Map<string, Map<string, Set<number>>>();

  /**
   * Index seams by every handle a test may reach them through.
   *
   * Args:
   *   seams: The effect seams, in report order.
   */
  constructor(seams: readonly TsSeam[]) {
    seams.forEach((seam, position) => {
      for (const name of seam.callNames) {
        addTo(this.byAttribute, `${seam.hooks.path}#${name}`, position);
      }
      const named =
        seam.implementation.kind === "function" ? functionName(seam.implementation.fn) : undefined;
      if (named !== undefined) {
        addTo(this.byAttribute, `${seam.module.path}#${named}`, position);
      }
      for (const field of seam.fields) {
        addTo(this.byField, `${seam.hooks.path}#${field}`, position);
        const fields = this.byHooks.get(seam.hooks.path) ?? new Map<string, Set<number>>();
        this.byHooks.set(seam.hooks.path, fields);
        addTo(fields, field, position);
      }
      for (const binder of seam.binders) {
        addTo(this.byBinder, binder, position);
      }
    });
  }

  /**
   * The seams a whole real bundle carries, less the fields replaced.
   *
   * Args:
   *   hooks: The bundle's hooks module.
   *   replaced: Field names given beside it.
   *
   * Returns:
   *   Seam positions.
   */
  wholeBundle(hooks: TsModule, replaced: ReadonlySet<string>): ReadonlySet<number> {
    const found = new Set<number>();
    for (const [field, positions] of this.byHooks.get(hooks.path) ?? new Map<string, Set<number>>()) {
      if (!replaced.has(field)) {
        positions.forEach((position) => found.add(position));
      }
    }
    return found;
  }
}

/** Reads one test module's functions against the seam maps. */
class TestModuleReader {
  /**
   * Bind a test module to the package.
   *
   * Args:
   *   index: The package.
   *   module: The test module.
   *   maps: Where each seam can be reached.
   *   sources: Bundle sources, ``<file>#<name>`` to hooks module.
   */
  constructor(
    private readonly index: PackageIndex,
    private readonly module: TsModule,
    private readonly maps: SeamMaps,
    private readonly sources: ReadonlyMap<string, TsModule>,
  ) {}

  /**
   * The ``<file>#<name>`` a name or namespace member resolves to.
   *
   * Args:
   *   node: An identifier, or ``ns.member`` on a namespace import.
   *
   * Returns:
   *   The declaring module's key, or ``undefined``.
   */
  key(node: ts.Expression): string | undefined {
    const chain = nameChain(node);
    const head = chain?.[0];
    const binding = head === undefined ? undefined : this.module.imports.get(head);
    if (chain === undefined || binding === undefined || chain.length > 2) {
      return undefined;
    }
    const member = chain[1];
    const named = member === undefined ? binding : binding.imported === "*" ? { ...binding, imported: member } : undefined;
    const resolved = named === undefined ? undefined : resolveName(this.index, named);
    return resolved === undefined ? undefined : `${resolved[0].path}#${resolved[1]}`;
  }

  /**
   * The hooks module of a real bundle an expression evaluates to.
   *
   * Args:
   *   node: An expression.
   *   locals: Local names bound to a real bundle in this function.
   *
   * Returns:
   *   The hooks module, or ``undefined``.
   */
  bundle(node: ts.Expression, locals: ReadonlyMap<string, TsModule>): TsModule | undefined {
    if (ts.isIdentifier(node) && locals.has(node.text)) {
      return locals.get(node.text);
    }
    const target = ts.isCallExpression(node) ? node.expression : node;
    const key = this.key(target);
    return key === undefined ? undefined : this.sources.get(key);
  }

  /**
   * Local names a function binds to a real bundle.
   *
   * Args:
   *   fn: A test, helper or fixture.
   *
   * Returns:
   *   Name to hooks module.
   */
  locals(fn: ts.Node): ReadonlyMap<string, TsModule> {
    const found = new Map<string, TsModule>();
    for (const node of descendants(fn)) {
      const hooks =
        ts.isVariableDeclaration(node) && node.initializer !== undefined
          ? this.bundle(node.initializer, found)
          : undefined;
      if (hooks !== undefined && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        found.set(node.name.text, hooks);
      }
    }
    return found;
  }

  /**
   * The seams one read refers to for real.
   *
   * Args:
   *   node: A node of a test body.
   *   locals: Local names bound to a real bundle.
   *
   * Returns:
   *   Seam positions.
   */
  readSeams(node: ts.Node, locals: ReadonlyMap<string, TsModule>): ReadonlySet<number> {
    const parent = node.parent;
    // A write replaces the implementation rather than running it
    // (``hooksNs.runReal = fake``), as a Python ``Store`` does.
    const assigned =
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      parent.left === node;
    if (ts.isIdentifier(node)) {
      // A member name, a property key, or a local or parameter named like
      // an implementation names nothing; a shorthand ``{ runReal }`` reads it.
      const declared =
        (ts.isPropertyAccessExpression(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isVariableDeclaration(parent) ||
          ts.isParameter(parent)) &&
        parent.name === node;
      return declared ? new Set() : this.attributeSeams(node);
    }
    if (!ts.isPropertyAccessExpression(node) || assigned) {
      return new Set();
    }
    const attribute = this.attributeSeams(node);
    if (attribute.size > 0) {
      return attribute;
    }
    const hooks = this.bundle(node.expression, locals);
    return hooks === undefined
      ? new Set()
      : (this.maps.byField.get(`${hooks.path}#${node.name.text}`) ?? new Set());
  }

  /**
   * The seams a name or namespace member is the implementation of.
   *
   * Args:
   *   node: An identifier or ``ns.member``.
   *
   * Returns:
   *   Seam positions.
   */
  attributeSeams(node: ts.Expression): ReadonlySet<number> {
    const key = this.key(node);
    return key === undefined ? new Set() : (this.maps.byAttribute.get(key) ?? new Set());
  }

  /**
   * The seams a call installs by handing over a whole real bundle, or by
   * calling a binder.
   *
   * Args:
   *   call: A call in a test body.
   *   locals: Local names bound to a real bundle.
   *
   * Returns:
   *   ``[handed over, bound]`` seam positions.
   */
  installs(
    call: ts.CallExpression,
    locals: ReadonlyMap<string, TsModule>,
  ): readonly [ReadonlySet<number>, ReadonlySet<number>] {
    const handed = new Set<number>();
    for (const argument of call.arguments) {
      const hooks = this.bundle(argument, locals);
      if (hooks !== undefined) {
        this.maps.wholeBundle(hooks, new Set()).forEach((position) => handed.add(position));
      }
    }
    const key = this.key(call.expression);
    return [handed, key === undefined ? new Set() : (this.maps.byBinder.get(key) ?? new Set())];
  }

  /**
   * The seams an object literal spreads a whole real bundle into.
   *
   * Args:
   *   literal: An object literal.
   *   locals: Local names bound to a real bundle.
   *
   * Returns:
   *   Every field of each spread bundle that the literal does not replace.
   */
  spreads(
    literal: ts.ObjectLiteralExpression,
    locals: ReadonlyMap<string, TsModule>,
  ): ReadonlySet<number> {
    const replaced = new Set(
      literal.properties.flatMap((property) =>
        property.name !== undefined && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
          ? [property.name.text]
          : [],
      ),
    );
    const found = new Set<number>();
    for (const property of literal.properties) {
      const hooks = ts.isSpreadAssignment(property)
        ? this.bundle(property.expression, locals)
        : undefined;
      if (hooks !== undefined) {
        this.maps.wholeBundle(hooks, replaced).forEach((position) => found.add(position));
      }
    }
    return found;
  }

  /**
   * The function a called name reaches, and whether it is in this file.
   *
   * Args:
   *   name: The called identifier.
   *
   * Returns:
   *   ``[function, same file]``, or ``undefined`` when it is neither this
   *   file's nor another test module's.
   */
  callee(name: string): readonly [ts.Node, boolean] | undefined {
    const local = this.module.functions.get(name);
    if (local !== undefined) {
      return [local, true];
    }
    const imported = importedFunction(this.index, this.module.imports.get(name));
    return imported !== undefined && isTestPath(imported[0].path, this.index.root)
      ? [imported[1], false]
      : undefined;
  }

  /**
   * What one function's own body does.
   *
   * Args:
   *   fn: A test callback, helper or fixture of this module.
   *   setup: The file's setup callbacks, fixtures of every test.
   *
   * Returns:
   *   Its facts.
   */
  facts(fn: ts.Node, setup: readonly ts.Node[]): Facts {
    const locals = this.locals(fn);
    const callees = new Set<ts.Node>(callsUnder(fn).map((call) => call.expression));
    const referenced = new Set<number>();
    const called = new Set<number>();
    const helpers: ts.Node[] = [];
    const fixtures: ts.Node[] = [...setup];
    const failures = new Set<string>();
    for (const node of descendants(fn)) {
      failureKinds(node).forEach((kind) => failures.add(kind));
      const read = this.readSeams(node, locals);
      read.forEach((position) => referenced.add(position));
      if (callees.has(node)) {
        read.forEach((position) => called.add(position));
      }
      if (ts.isObjectLiteralExpression(node)) {
        this.spreads(node, locals).forEach((position) => referenced.add(position));
      }
      if (!ts.isCallExpression(node)) {
        continue;
      }
      const [handed, bound] = this.installs(node, locals);
      handed.forEach((position) => referenced.add(position));
      bound.forEach((position) => called.add(position));
      const target = ts.isIdentifier(node.expression) ? this.callee(node.expression.text) : undefined;
      if (target !== undefined && target[0] !== fn) {
        (target[1] ? helpers : fixtures).push(target[0]);
      }
    }
    return { referenced, called, failures, helpers, fixtures };
  }
}

/**
 * The callback a test-runner call registers, if the call is one.
 *
 * Args:
 *   call: A call.
 *   names: The runner functions to recognise.
 *
 * Returns:
 *   ``[title, callback]``, or ``undefined``.
 */
export function runnerCallback(
  call: ts.CallExpression,
  names: ReadonlySet<string>,
): readonly [string, ts.FunctionLikeDeclaration] | undefined {
  const callee = ts.isCallExpression(call.expression) ? call.expression.expression : call.expression;
  const head = nameChain(callee)?.[0];
  const callback = call.arguments[call.arguments.length - 1];
  if (head === undefined || !names.has(head) || callback === undefined || !isFunctionNode(callback)) {
    return undefined;
  }
  const first = call.arguments[0];
  const title = first !== undefined && ts.isStringLiteralLike(first) ? first.text : head;
  return [title, callback];
}

/**
 * The facts reachable from a test.
 *
 * Args:
 *   facts: Every unit's own facts.
 *   start: The test callback.
 *   withFixtures: Whether to follow fixtures as well as same-file helpers.
 *
 * Returns:
 *   Each reached unit's facts once.
 */
function walk(
  facts: ReadonlyMap<ts.Node, Facts>,
  start: ts.Node,
  withFixtures: boolean,
): readonly Facts[] {
  const found: Facts[] = [];
  const pending: ts.Node[] = [start];
  const seen = new Set<ts.Node>();
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const own = seen.has(node) ? undefined : facts.get(node);
    seen.add(node);
    if (own === undefined) {
      continue;
    }
    found.push(own);
    pending.push(...own.helpers, ...(withFixtures ? own.fixtures : []));
  }
  return found;
}

/**
 * Every test that runs each seam's real implementation.
 *
 * Args:
 *   index: The package.
 *   census: The package's seams and bundle sources.
 *   items: The effect seams, in report order, each carried in an item
 *     the caller gets back beside its runs.
 *
 * Returns:
 *   ``[item, runs]`` per item, in the order given, ``runs`` being the
 *   tests that run its seam's real implementation.
 */
export function realTwins<Item extends { readonly seam: TsSeam }>(
  index: PackageIndex,
  census: SeamCensus,
  items: readonly Item[],
): readonly (readonly [Item, readonly TwinRun[]])[] {
  const maps = new SeamMaps(items.map((item) => item.seam));
  const facts = new Map<ts.Node, Facts>();
  const tests: (readonly [string, ts.Node])[] = [];
  for (const module of index.modules.filter((each) => isTestPath(each.path, index.root))) {
    const reader = new TestModuleReader(index, module, maps, census.bundleSources);
    const calls = callsUnder(module.source).filter(ts.isCallExpression);
    const setup = calls.flatMap((call): ts.Node[] => {
      const registered = runnerCallback(call, SETUP_CALLS);
      return registered === undefined ? [] : [registered[1]];
    });
    const relative = path.relative(index.root, module.path).replace(/\\/g, "/");
    for (const fn of module.functions.values()) {
      facts.set(fn, reader.facts(fn, []));
    }
    for (const fn of setup) {
      facts.set(fn, reader.facts(fn, []));
    }
    for (const call of calls) {
      const registered = runnerCallback(call, TEST_CALLS);
      if (registered !== undefined) {
        facts.set(registered[1], reader.facts(registered[1], setup));
        tests.push([`${relative}::${registered[0]}`, registered[1]]);
      }
    }
  }
  const results = tests.map(([label, node]) => {
    const reached = new Set<number>();
    walk(facts, node, true).forEach((own) => own.called.forEach((p) => reached.add(p)));
    const sameFile = walk(facts, node, false);
    sameFile.forEach((own) => own.referenced.forEach((p) => reached.add(p)));
    const failures = new Set(sameFile.flatMap((own) => [...own.failures]));
    return { label, reached, failures };
  });
  return items.map((item, position) => [
    item,
    results
      .filter((result) => result.reached.has(position))
      .map((result): TwinRun => ({ test: result.label, failures: result.failures })),
  ]);
}
