/**
 * Static analysis guard — the functions a TypeScript package's hooks
 * expose, and which of them reach the world (board task c96e8791).
 *
 * A SEAM is one real implementation a ``_test_hooks.ts`` module stands
 * for, found in three places:
 *
 *   * in the hooks module itself: a top-level function that is exported
 *     or called nowhere else in it, a top-level ``const`` bound straight
 *     to a primitive, to a function of the package or to what a factory of
 *     the package builds, and every property of an object literal there
 *     (``{ spawnConnector: (c, a) => spawn(c, a) }``);
 *   * in the package's own code, every property of an object literal
 *     passed to a ``set...Hooks(...)`` function (cloudflared's entry and
 *     wiki-check's ``installNodeDefaultHooks``); the named function the
 *     call sits in is the seam's BINDER, and a test that calls it installs
 *     the real implementation;
 *   * every property of an object literal that initialises a variable, or
 *     is returned by a function, typed with an interface a hooks module
 *     declares (pg-backup-sidecar's ``defaultFilesystemHooks``).
 *
 * A property's value is a function, the name of one, or a primitive bound
 * directly (``fetch: globalThis.fetch.bind(globalThis)``). The variables
 * and functions that build a real bundle are BUNDLE SOURCES: a test reads
 * a real field through ``createDefaultHooks().spawn`` or
 * ``defaultFilesystemHooks.readFile``. The shapes a seam is described by
 * live in :file:`effect-seam-shapes.ts`.
 */

import ts from "typescript";

import { callsUnder, importedFunction, primitiveOf, reachEffect } from "./effect-graph.js";
import type { Effect } from "./effect-graph.js";
import { descendants, isFunctionNode, isTestPath, nameChain, resolveName } from "./effect-modules.js";
import { isAccessorName } from "./effect-primitives.js";
import type { PackageIndex, TsModule } from "./effect-modules.js";
import {
  enclosingFunction,
  hooksOfType,
  isHooksModule,
  lineOf,
  literalOf,
  memberOf,
  topLevelFunctions,
} from "./effect-seam-shapes.js";
import type {
  FactoryImplementation,
  FunctionImplementation,
  PrimitiveImplementation,
  SeamCensus,
  TsSeam,
} from "./effect-seam-shapes.js";

/** A setter that installs a bundle. */
const SETTER_NAME = /^set\w*Hooks$/;

/** A seam being assembled; its sets fill as more exposures are found. */
interface Draft extends TsSeam {
  readonly callNames: Set<string>;
  readonly fields: Set<string>;
  readonly hookNames: Set<string>;
  readonly binders: Set<string>;
}

/** Accumulates seams across the three places they are found. */
class Census {
  readonly drafts = new Map<ts.Node, Draft>();
  readonly bundleSources = new Map<string, TsModule>();

  /**
   * Bind the census to its package.
   *
   * Args:
   *   index: The package.
   */
  constructor(private readonly index: PackageIndex) {}

  /**
   * Record one implementation under a hooks module.
   *
   * Args:
   *   key: The node the seam is deduplicated by and anchored at.
   *   hooks: The exposing hooks module.
   *   module: The module the implementation is written in.
   *   name: The report name.
   *   implementation: What runs.
   *
   * Returns:
   *   The draft, new or existing.
   */
  draft(
    key: ts.Node,
    hooks: TsModule,
    module: TsModule,
    name: string,
    implementation: FunctionImplementation | PrimitiveImplementation | FactoryImplementation,
  ): Draft {
    const existing = this.drafts.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const created: Draft = {
      hooks,
      module,
      name,
      implementation,
      line: lineOf(key),
      callNames: new Set(),
      fields: new Set(),
      hookNames: new Set(),
      binders: new Set(),
    };
    this.drafts.set(key, created);
    return created;
  }

  /**
   * Record every property of a real bundle literal as a field seam.
   *
   * Args:
   *   literal: The object literal.
   *   module: The module it is written in.
   *   hooks: The hooks module whose bundle it is.
   *   binder: ``<file>#<function>`` of a function whose call installs
   *     it, or ``undefined``.
   */
  bundle(
    literal: ts.ObjectLiteralExpression,
    module: TsModule,
    hooks: TsModule,
    binder: string | undefined,
  ): void {
    for (const property of literal.properties) {
      const member = memberOf(property);
      const found = member === undefined ? undefined : this.memberDraft(member[1], module, hooks, member[0]);
      if (member === undefined || found === undefined) {
        continue;
      }
      found.fields.add(member[0]);
      if (binder !== undefined) {
        found.binders.add(binder);
      }
    }
  }

  /**
   * The draft one object-literal member's value stands for.
   *
   * Args:
   *   value: The member's value, or the method itself.
   *   module: The module it is written in.
   *   hooks: The exposing hooks module.
   *   field: The member's name.
   *
   * Returns:
   *   The draft, or ``undefined`` for a value that is no implementation.
   */
  memberDraft(
    value: ts.Expression | ts.MethodDeclaration,
    module: TsModule,
    hooks: TsModule,
    field: string,
  ): Draft | undefined {
    if (ts.isMethodDeclaration(value)) {
      return this.draft(value, hooks, module, field, { kind: "function", fn: value, module });
    }
    if (isFunctionNode(value)) {
      return this.draft(value, hooks, module, field, { kind: "function", fn: value, module });
    }
    const plain = this.implementationOf(value, module);
    if (plain !== undefined) {
      const [key, owner, implementation] = plain;
      // A named function is reported by the name it is bound by here; a
      // primitive by the field it fills.
      const name = implementation.kind === "function" ? value.getText() : field;
      return this.draft(key, hooks, owner, name, implementation);
    }
    const factory = ts.isCallExpression(value) ? this.functionNamed(value.expression, module) : undefined;
    if (factory === undefined || !ts.isCallExpression(value)) {
      return undefined;
    }
    const args = value.arguments.flatMap((argument) => {
      const found = this.implementationOf(argument, module);
      return found === undefined ? [] : [found[2]];
    });
    return this.draft(value, hooks, factory[0], field, {
      kind: "factory",
      fn: factory[1],
      module: factory[0],
      arguments: args,
    });
  }

  /**
   * The function an identifier names, in its module or imported.
   *
   * Args:
   *   node: An expression.
   *   module: The module it sits in.
   *
   * Returns:
   *   The defining module and the function, or ``undefined``.
   */
  functionNamed(
    node: ts.Expression,
    module: TsModule,
  ): readonly [TsModule, ts.FunctionLikeDeclaration] | undefined {
    if (!ts.isIdentifier(node)) {
      return undefined;
    }
    const local = module.functions.get(node.text);
    return local === undefined
      ? importedFunction(this.index, module.imports.get(node.text))
      : [module, local];
  }

  /**
   * What a value is when it is a primitive or the name of a function.
   *
   * Args:
   *   value: An expression.
   *   module: The module it sits in.
   *
   * Returns:
   *   ``[node to key the seam by, defining module, implementation]``, or
   *   ``undefined``.
   */
  implementationOf(
    value: ts.Expression,
    module: TsModule,
  ):
    | readonly [ts.Node, TsModule, FunctionImplementation | PrimitiveImplementation]
    | undefined {
    const primitive = primitiveOf(value, module);
    if (primitive !== undefined) {
      return [value, module, { kind: "primitive", effect: primitive[0], primitive: primitive[1] }];
    }
    const target = this.functionNamed(value, module);
    return target === undefined
      ? undefined
      : [target[1], target[0], { kind: "function", fn: target[1], module: target[0] }];
  }

  /**
   * Record the seams a hooks module declares at its top level.
   *
   * Args:
   *   hooks: The hooks module.
   */
  hooksModule(hooks: TsModule): void {
    const called = new Set(
      callsUnder(hooks.source).flatMap((call) =>
        ts.isIdentifier(call.expression) ? [call.expression.text] : [],
      ),
    );
    for (const [name, fn, exported] of topLevelFunctions(hooks)) {
      if (exported || !called.has(name)) {
        this.draft(fn, hooks, hooks, name, { kind: "function", fn, module: hooks }).callNames.add(name);
      }
      if (!isAccessorName(name)) {
        this.bundleSources.set(`${hooks.path}#${name}`, hooks);
      }
    }
    for (const [name, declaration] of hooks.variables) {
      const value = declaration.initializer;
      if (value !== undefined && !isFunctionNode(value)) {
        // A module-level binding's only handle is the rebindable hook
        // name, so it gives no twin form of its own: a primitive or a
        // factory's product is always reported, and a named function is
        // reached by its own name (board task cc7222ca).
        this.memberDraft(value, hooks, hooks, name)?.hookNames.add(name);
      }
    }
    for (const node of descendants(hooks.source)) {
      if (ts.isObjectLiteralExpression(node)) {
        this.bundle(node, hooks, hooks, undefined);
      }
    }
  }

  /**
   * Record the real bundles the package's own code builds and installs.
   *
   * Args:
   *   module: A module of the package that is neither a hooks module nor
   *     test code.
   */
  packageModule(module: TsModule): void {
    for (const call of callsUnder(module.source)) {
      const setter = ts.isCallExpression(call) ? this.setterHooks(module, call) : undefined;
      if (setter === undefined || !ts.isCallExpression(call)) {
        continue;
      }
      for (const argument of call.arguments) {
        if (ts.isObjectLiteralExpression(argument)) {
          this.bundle(argument, module, setter, enclosingFunction(call, module.path));
        }
      }
    }
    for (const [name, declaration] of module.variables) {
      const hooks = hooksOfType(this.index, module, declaration.type);
      const literal = literalOf(declaration.initializer);
      if (hooks !== undefined && literal !== undefined) {
        this.bundle(literal, module, hooks, undefined);
        this.bundleSources.set(`${module.path}#${name}`, hooks);
      }
    }
    for (const [name, fn] of module.functions) {
      const hooks = hooksOfType(this.index, module, fn.type);
      if (hooks === undefined) {
        continue;
      }
      this.bundleSources.set(`${module.path}#${name}`, hooks);
      const body = fn.body;
      const returns = [
        ...(body !== undefined && !ts.isBlock(body) ? [body] : []),
        ...descendants(fn).flatMap((node) =>
          ts.isReturnStatement(node) && node.expression !== undefined ? [node.expression] : [],
        ),
      ];
      for (const returned of returns) {
        const literal = literalOf(returned);
        if (literal !== undefined) {
          this.bundle(literal, module, hooks, undefined);
        }
      }
    }
  }

  /**
   * The hooks module a ``set...Hooks(...)`` call installs into.
   *
   * Args:
   *   module: The module the call sits in.
   *   call: The call.
   *
   * Returns:
   *   The module declaring the setter, or ``undefined`` when the callee is
   *   no setter of this package.
   */
  setterHooks(module: TsModule, call: ts.CallExpression): TsModule | undefined {
    const chain = nameChain(call.expression);
    const name = chain?.[chain.length - 1];
    const head = chain?.[0];
    if (chain === undefined || name === undefined || head === undefined || !SETTER_NAME.test(name)) {
      return undefined;
    }
    if (chain.length === 1 && module.functions.has(name)) {
      return module;
    }
    const binding = module.imports.get(head);
    const named = binding === undefined || chain.length === 1 ? binding : { ...binding, imported: name };
    return named === undefined ? undefined : resolveName(this.index, named)?.[0];
  }
}

/**
 * Every seam of a package and the sources of its real bundles.
 *
 * Args:
 *   index: The package.
 *
 * Returns:
 *   The census.
 */
export function seamCensus(index: PackageIndex): SeamCensus {
  const census = new Census(index);
  for (const module of index.modules) {
    if (isHooksModule(module)) {
      census.hooksModule(module);
    } else if (!isTestPath(module.path, index.root)) {
      census.packageModule(module);
    }
  }
  return { seams: [...census.drafts.values()], bundleSources: census.bundleSources };
}

/**
 * What a seam's implementation reaches.
 *
 * Args:
 *   index: The package.
 *   seam: The seam.
 *
 * Returns:
 *   The primitive a direct binding names, or the first one its function
 *   reaches following bare names only; ``undefined`` when it reaches none.
 */
export function seamEffect(index: PackageIndex, seam: TsSeam): Effect | undefined {
  return implementationEffect(index, seam.name, seam.implementation);
}

/**
 * What one implementation reaches.
 *
 * Args:
 *   index: The package.
 *   name: The name the chain starts with for a primitive.
 *   implementation: The implementation.
 *
 * Returns:
 *   A primitive's own effect; a function's first effect following bare
 *   names only; a factory's, or else the first its arguments reach.
 */
function implementationEffect(
  index: PackageIndex,
  name: string,
  implementation: FunctionImplementation | PrimitiveImplementation | FactoryImplementation,
): Effect | undefined {
  if (implementation.kind === "primitive") {
    return { kind: implementation.effect, chain: [name, implementation.primitive] };
  }
  const own = reachEffect(index, implementation.module, implementation.fn, new Set(), false);
  if (implementation.kind === "function") {
    return own;
  }
  if (own !== undefined) {
    return { kind: own.kind, chain: [name, ...own.chain] };
  }
  for (const argument of implementation.arguments) {
    const reached =
      argument.kind === "primitive"
        ? { kind: argument.effect, chain: [argument.primitive] }
        : reachEffect(index, argument.module, argument.fn, new Set(), false);
    if (reached !== undefined) {
      return { kind: reached.kind, chain: [name, ...reached.chain] };
    }
  }
  return undefined;
}
