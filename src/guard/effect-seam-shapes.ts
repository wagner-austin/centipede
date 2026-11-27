/**
 * Static analysis guard — the shapes a TypeScript seam is described by,
 * and the syntax readers the census finds them with (board task c96e8791).
 *
 * :file:`effect-seams.ts` walks a package and records each seam a hooks
 * module stands for; this module holds what a seam IS (its implementation
 * kinds and the census it lands in) and the readers that take one node of
 * a hooks module or a bundle literal apart: which hooks module a type
 * annotation names, which object literal an initialiser builds, which
 * field a literal member fills, and which top-level functions a module
 * declares.
 */

import * as path from "path";
import ts from "typescript";

import { functionName, isFunctionNode, nameChain, resolveName } from "./effect-modules.js";
import type { PackageIndex, TsModule } from "./effect-modules.js";

/** The basename that makes a module a hooks module. */
export const HOOKS_BASENAME = "_test_hooks.ts";

/** A seam whose implementation is a function of the package. */
export interface FunctionImplementation {
  readonly kind: "function";
  readonly fn: ts.FunctionLikeDeclaration;
  /** The module the function is written in. */
  readonly module: TsModule;
}

/** A seam bound straight to a primitive. */
export interface PrimitiveImplementation {
  readonly kind: "primitive";
  /** The primitive's effect kind. */
  readonly effect: string;
  /** The resolved primitive. */
  readonly primitive: string;
}

/**
 * A seam whose value is built by a call to a function of the package
 * (``runGit: makeNodeRunGit(spawnAndCollect, root)``): the factory's own
 * walk, and the function or primitive arguments it is handed, are what
 * run.
 */
export interface FactoryImplementation {
  readonly kind: "factory";
  readonly fn: ts.FunctionLikeDeclaration;
  readonly module: TsModule;
  /** The arguments that are functions of the package or primitives. */
  readonly arguments: readonly (FunctionImplementation | PrimitiveImplementation)[];
}

/** One real implementation a hooks module stands for. */
export interface TsSeam {
  /** The hooks module whose bundle or attribute exposes it. */
  readonly hooks: TsModule;
  /** The module the implementation is written in. */
  readonly module: TsModule;
  /** The name the report shows. */
  readonly name: string;
  /** What runs. */
  readonly implementation: FunctionImplementation | PrimitiveImplementation | FactoryImplementation;
  /** The line the report is anchored at. */
  readonly line: number;
  /** Names a test may call it by: a function's own name. */
  readonly callNames: ReadonlySet<string>;
  /** Bundle field names it is bound to. */
  readonly fields: ReadonlySet<string>;
  /**
   * Top-level ``const`` names the hooks module binds it to. A call through
   * one runs it, so a state change reaches it there, but a test may have
   * rebound the name to a fake, so a reference to one is no twin (board
   * task cc7222ca).
   */
  readonly hookNames: ReadonlySet<string>;
  /** ``<file>#<function>`` of each function whose call installs it. */
  readonly binders: ReadonlySet<string>;
}

/** Every seam of a package, and the sources of real bundles. */
export interface SeamCensus {
  /** Every seam, effect or not. */
  readonly seams: readonly TsSeam[];
  /** ``<file>#<name>`` of each bundle source, to its hooks module. */
  readonly bundleSources: ReadonlyMap<string, TsModule>;
}

/**
 * Whether a module is a hooks module.
 *
 * Args:
 *   module: A parsed module.
 *
 * Returns:
 *   True for a file named :data:`HOOKS_BASENAME`.
 */
export function isHooksModule(module: TsModule): boolean {
  return path.basename(module.path) === HOOKS_BASENAME;
}

/**
 * The line a node starts on, one-based.
 *
 * Args:
 *   node: A node.
 *
 * Returns:
 *   The line.
 */
export function lineOf(node: ts.Node): number {
  const source = node.getSourceFile();
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/**
 * The named function a node sits inside, if any.
 *
 * Args:
 *   node: A node.
 *   file: The module's path, which the key is spelled with: a source
 *     file's own ``fileName`` is normalised to ``/`` and would match no
 *     other key on Windows.
 *
 * Returns:
 *   ``<file>#<name>`` of the nearest enclosing named function.
 */
export function enclosingFunction(node: ts.Node, file: string): string | undefined {
  for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
    const name = isFunctionNode(current) ? functionName(current) : undefined;
    if (name !== undefined) {
      return `${file}#${name}`;
    }
  }
  return undefined;
}

/**
 * The hooks module a type annotation names, if it names one.
 *
 * Args:
 *   index: The package.
 *   module: The module carrying the annotation.
 *   type: The annotation.
 *
 * Returns:
 *   The hooks module declaring the type, or ``undefined``.
 */
export function hooksOfType(
  index: PackageIndex,
  module: TsModule,
  type: ts.TypeNode | undefined,
): TsModule | undefined {
  if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) {
    return undefined;
  }
  const wrapped = type.typeArguments?.[0];
  if (type.typeName.text === "Readonly" && wrapped !== undefined) {
    return hooksOfType(index, module, wrapped);
  }
  const binding = module.imports.get(type.typeName.text);
  const declaring = binding === undefined ? module : resolveName(index, binding)?.[0];
  return declaring !== undefined && isHooksModule(declaring) ? declaring : undefined;
}

/**
 * The object literal an expression builds, through ``Object.freeze``.
 *
 * Args:
 *   node: An expression, or nothing.
 *
 * Returns:
 *   The literal for ``{...}`` and ``Object.freeze({...})``, else
 *   ``undefined``.
 */
export function literalOf(node: ts.Expression | undefined): ts.ObjectLiteralExpression | undefined {
  const bare = node !== undefined && ts.isParenthesizedExpression(node) ? node.expression : node;
  if (bare !== undefined && ts.isObjectLiteralExpression(bare)) {
    return bare;
  }
  const frozen =
    bare !== undefined && ts.isCallExpression(bare) && nameChain(bare.expression)?.join(".") === "Object.freeze"
      ? bare.arguments[0]
      : undefined;
  return frozen !== undefined && ts.isObjectLiteralExpression(frozen) ? frozen : undefined;
}

/**
 * The field an object-literal member binds, and what it binds there.
 *
 * Args:
 *   property: A member of an object literal.
 *
 * Returns:
 *   ``[field, value]``: a property's value, a shorthand's identifier, or
 *   the method itself; ``undefined`` for a spread, an accessor or a
 *   computed name.
 */
export function memberOf(
  property: ts.ObjectLiteralElementLike,
): readonly [string, ts.Expression | ts.MethodDeclaration] | undefined {
  const value = ts.isPropertyAssignment(property)
    ? property.initializer
    : ts.isShorthandPropertyAssignment(property)
      ? property.name
      : ts.isMethodDeclaration(property)
        ? property
        : undefined;
  const name = property.name;
  if (value === undefined || name === undefined) {
    return undefined;
  }
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? [name.text, value] : undefined;
}

/**
 * The top-level functions of a module, with whether each is exported.
 *
 * Args:
 *   module: The module.
 *
 * Returns:
 *   ``[name, function, exported]`` for each function declaration and each
 *   ``const`` bound to a function expression or arrow.
 */
export function topLevelFunctions(
  module: TsModule,
): readonly (readonly [string, ts.FunctionLikeDeclaration, boolean])[] {
  const found: (readonly [string, ts.FunctionLikeDeclaration, boolean])[] = [];
  const exported = (node: ts.Declaration): boolean =>
    (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;
  for (const statement of module.source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      found.push([statement.name.text, statement, exported(statement)]);
    }
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      const value = declaration.initializer;
      if (ts.isIdentifier(declaration.name) && value !== undefined && isFunctionNode(value)) {
        found.push([declaration.name.text, value, exported(declaration)]);
      }
    }
  }
  return found;
}
