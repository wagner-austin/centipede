/**
 * Static analysis guard — one package's TypeScript modules, parsed once
 * for the effect rules (board task c96e8791).
 *
 * Each module records its import bindings (type-only ones included, since
 * a hooks bundle is recognised by the interface it is typed with), its
 * named re-exports and ``export *`` targets (a test imports the real
 * hooks through an ``index.ts`` as often as from their own file), and
 * every named function at any depth. :func:`resolveName` chases a binding
 * through re-exports to the module that declares the name.
 */

import * as path from "path";
import ts from "typescript";

import { findTsFiles } from "./fs-walk.js";
import type { GuardIO } from "./types.js";

/** One import or re-export binding of a module. */
export interface ImportBinding {
  /**
   * The resolved file of a relative specifier, or ``undefined`` for a
   * package or built-in module.
   */
  readonly target: string | undefined;
  /**
   * The module a non-relative specifier names, without ``node:`` and with
   * ``/`` spelled ``.`` (``fs/promises`` is ``fs.promises``).
   */
  readonly module: string;
  /** The imported name; ``*`` for a namespace, ``default`` for a default. */
  readonly imported: string;
}

/** One parsed module of the package. */
export interface TsModule {
  /** The file, absolute. */
  readonly path: string;
  /** The parsed source. */
  readonly source: ts.SourceFile;
  /** Every import binding, by local name. */
  readonly imports: ReadonlyMap<string, ImportBinding>;
  /** Every named re-export (``export { a as b } from``), by exported name. */
  readonly reexports: ReadonlyMap<string, ImportBinding>;
  /** Every ``export * from`` target that resolved to a package file. */
  readonly starExports: readonly string[];
  /** Every named function at any depth; the first of a name wins. */
  readonly functions: ReadonlyMap<string, ts.FunctionLikeDeclaration>;
  /** Every top-level variable declaration, by name. */
  readonly variables: ReadonlyMap<string, ts.VariableDeclaration>;
}

/** Every module of one package, by file. */
export interface PackageIndex {
  /** The package root, absolute. */
  readonly root: string;
  /** Every module, in walk order. */
  readonly modules: readonly TsModule[];
  /** Every module by its absolute file. */
  readonly byPath: ReadonlyMap<string, TsModule>;
}

/**
 * Every node under a node, in pre-order.
 *
 * Args:
 *   node: The root.
 *
 * Returns:
 *   The root's descendants, not the root itself.
 */
export function descendants(node: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (child: ts.Node): void => {
    found.push(child);
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return found;
}

/**
 * Whether a node is a function with a body the graph can walk.
 *
 * Args:
 *   node: Any node.
 *
 * Returns:
 *   True for a function declaration or expression, an arrow function or a
 *   method.
 */
export function isFunctionNode(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

/**
 * The name a function is known by.
 *
 * Args:
 *   node: A function.
 *
 * Returns:
 *   A declaration's or method's own name, or the variable or property an
 *   expression is bound to; ``undefined`` for an anonymous one.
 */
export function functionName(node: ts.FunctionLikeDeclaration): string | undefined {
  if (node.name !== undefined && ts.isIdentifier(node.name)) {
    return node.name.text;
  }
  const parent = node.parent;
  if (
    (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
    ts.isIdentifier(parent.name)
  ) {
    return parent.name.text;
  }
  return undefined;
}

/**
 * The module name a non-relative specifier stands for.
 *
 * Args:
 *   specifier: An import specifier.
 *
 * Returns:
 *   It without ``node:``, with ``/`` spelled ``.``.
 */
export function moduleOf(specifier: string): string {
  return specifier.replace(/^node:/, "").replace(/\//g, ".");
}

/**
 * The file a relative specifier names, among the package's files.
 *
 * Args:
 *   importer: The importing file, absolute.
 *   specifier: The specifier.
 *   files: Every file of the package, absolute.
 *
 * Returns:
 *   The file, or ``undefined`` for a non-relative specifier or one no file
 *   carries (``./x.js`` names ``./x.ts``, ``./x`` names ``./x.ts`` or
 *   ``./x/index.ts``).
 */
export function resolveSpecifier(
  importer: string,
  specifier: string,
  files: ReadonlySet<string>,
): string | undefined {
  if (!specifier.startsWith(".")) {
    return undefined;
  }
  const base = path.resolve(path.dirname(importer), specifier);
  const candidates = [base.replace(/\.js$/, ".ts"), `${base}.ts`, path.join(base, "index.ts")];
  return candidates.find((candidate) => files.has(candidate));
}

/**
 * The bindings one import or re-export clause declares.
 *
 * Args:
 *   named: The clause's named bindings or exports.
 *   target: The specifier's resolved file.
 *   module: The specifier's module name.
 *
 * Returns:
 *   ``[local or exported name, binding]`` pairs.
 */
function namedBindings(
  named: ts.NamedImportBindings | ts.NamedExportBindings,
  target: string | undefined,
  module: string,
): readonly (readonly [string, ImportBinding])[] {
  if (ts.isNamespaceImport(named) || ts.isNamespaceExport(named)) {
    return [[named.name.text, { target, module, imported: "*" }]];
  }
  return named.elements.map((element): readonly [string, ImportBinding] => [
    element.name.text,
    { target, module, imported: (element.propertyName ?? element.name).text },
  ]);
}

/** What one module's import and export statements declare. */
interface ModuleLinks {
  readonly imports: ReadonlyMap<string, ImportBinding>;
  readonly reexports: ReadonlyMap<string, ImportBinding>;
  readonly starExports: readonly string[];
}

/**
 * Every import, re-export and star export a source file declares.
 *
 * Args:
 *   source: The parsed file.
 *   files: Every file of the package, absolute.
 *
 * Returns:
 *   The three tables.
 */
function moduleLinks(source: ts.SourceFile, files: ReadonlySet<string>): ModuleLinks {
  const imports = new Map<string, ImportBinding>();
  const reexports = new Map<string, ImportBinding>();
  const starExports: string[] = [];
  const linkOf = (specifier: ts.StringLiteral): readonly [string | undefined, string] => [
    resolveSpecifier(source.fileName, specifier.text, files),
    moduleOf(specifier.text),
  ];
  for (const statement of source.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const [target, module] = linkOf(statement.moduleSpecifier);
      const clause = statement.exportClause;
      if (clause === undefined) {
        starExports.push(...(target === undefined ? [] : [target]));
        continue;
      }
      for (const [name, binding] of namedBindings(clause, target, module)) {
        reexports.set(name, binding);
      }
    }
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const [target, module] = linkOf(statement.moduleSpecifier);
    const clause = statement.importClause;
    if (clause?.name !== undefined) {
      imports.set(clause.name.text, { target, module, imported: "default" });
    }
    const named = clause?.namedBindings;
    for (const [name, binding] of named === undefined ? [] : namedBindings(named, target, module)) {
      imports.set(name, binding);
    }
  }
  return { imports, reexports, starExports };
}

/**
 * Parse one module.
 *
 * Args:
 *   file: The file, absolute.
 *   content: Its text.
 *   files: Every file of the package, absolute.
 *
 * Returns:
 *   The parsed module.
 */
export function parseModule(file: string, content: string, files: ReadonlySet<string>): TsModule {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const functions = new Map<string, ts.FunctionLikeDeclaration>();
  for (const node of descendants(source)) {
    const name = isFunctionNode(node) ? functionName(node) : undefined;
    if (isFunctionNode(node) && name !== undefined && !functions.has(name)) {
      functions.set(name, node);
    }
  }
  const variables = new Map<string, ts.VariableDeclaration>();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) {
        variables.set(declaration.name.text, declaration);
      }
    }
  }
  return { path: file, source, ...moduleLinks(source, files), functions, variables };
}

/**
 * Index every ``.ts`` file under the package's scan directories.
 *
 * Args:
 *   rootDir: The package root.
 *   scanDirs: Directory names relative to it.
 *   io: Injectable filesystem operations.
 *
 * Returns:
 *   The index.
 */
export function buildIndex(
  rootDir: string,
  scanDirs: readonly string[],
  io: GuardIO,
): PackageIndex {
  const root = path.resolve(rootDir);
  const paths = scanDirs.flatMap((dir) =>
    findTsFiles(path.join(root, dir), io).map((file) => path.resolve(file)),
  );
  const files = new Set(paths);
  const modules = paths.map((file) => parseModule(file, io.readFileSync(file, "utf8"), files));
  return { root, modules, byPath: new Map(modules.map((module) => [module.path, module])) };
}

/**
 * Whether a module declares a name itself.
 *
 * Args:
 *   module: The module.
 *   name: The name.
 *
 * Returns:
 *   True for a function, a top-level variable, or a top-level interface,
 *   class or type declaration of that name.
 */
function declares(module: TsModule, name: string): boolean {
  if (module.functions.has(name) || module.variables.has(name)) {
    return true;
  }
  return module.source.statements.some(
    (statement) =>
      (ts.isInterfaceDeclaration(statement) || ts.isClassDeclaration(statement)) &&
      statement.name?.text === name,
  );
}

/**
 * The module that declares the name a binding imports, through re-exports.
 *
 * Args:
 *   index: The package.
 *   binding: An import binding.
 *
 * Returns:
 *   The declaring module and the name it declares, or ``undefined`` for a
 *   package import, a namespace binding, or a name no file declares.
 */
export function resolveName(
  index: PackageIndex,
  binding: ImportBinding,
): readonly [TsModule, string] | undefined {
  const pending: (readonly [string | undefined, string])[] = [[binding.target, binding.imported]];
  const seen = new Set<string>();
  for (let item = pending.shift(); item !== undefined; item = pending.shift()) {
    const [target, name] = item;
    const module = target === undefined ? undefined : index.byPath.get(target);
    if (module === undefined || name === "*" || seen.has(`${module.path}#${name}`)) {
      continue;
    }
    seen.add(`${module.path}#${name}`);
    if (declares(module, name)) {
      return [module, name];
    }
    const next = module.reexports.get(name);
    if (next !== undefined) {
      pending.push([next.target, next.imported]);
    }
    pending.push(...module.starExports.map((star): readonly [string, string] => [star, name]));
  }
  return undefined;
}

/**
 * The name chain an expression spells.
 *
 * Args:
 *   node: An expression.
 *
 * Returns:
 *   ``["a", "b", "c"]`` for ``a.b.c``, or ``undefined`` when it does not
 *   end at an identifier.
 */
export function nameChain(node: ts.Expression): readonly string[] | undefined {
  if (ts.isIdentifier(node)) {
    return [node.text];
  }
  if (ts.isPropertyAccessExpression(node)) {
    const inner = nameChain(node.expression);
    return inner === undefined ? undefined : [...inner, node.name.text];
  }
  return undefined;
}

/**
 * The dotted callee an expression reaches once its head is resolved.
 *
 * Args:
 *   callee: A call's or ``new``'s callee, or a bound value.
 *   module: The module it sits in.
 *
 * Returns:
 *   ``child_process.spawn`` for ``spawn`` imported from
 *   ``node:child_process``, the chain itself for a global (``fetch``, and
 *   ``globalThis.fetch`` read as ``fetch``), ``undefined`` for a
 *   first-party import or a callee that is no chain.
 */
export function resolveCallee(callee: ts.Expression, module: TsModule): string | undefined {
  const spelled = nameChain(callee);
  if (spelled === undefined) {
    return undefined;
  }
  const chain = spelled[0] === "globalThis" ? spelled.slice(1) : spelled;
  const [head, ...rest] = chain;
  const binding = head === undefined ? undefined : module.imports.get(head);
  if (binding === undefined) {
    return chain.join(".");
  }
  if (binding.target !== undefined) {
    return undefined;
  }
  const base =
    binding.imported === "*" || binding.imported === "default"
      ? binding.module
      : `${binding.module}.${binding.imported}`;
  return [base, ...rest].join(".");
}

/**
 * Whether a file is test code rather than the package's own.
 *
 * Args:
 *   file: A file, absolute.
 *   root: The package root, absolute.
 *
 * Returns:
 *   True under ``tests/``, or for a ``*.test.ts`` or ``*.spec.ts`` file.
 */
export function isTestPath(file: string, root: string): boolean {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  return (
    relative.startsWith("tests/") || file.endsWith(".test.ts") || file.endsWith(".spec.ts")
  );
}
