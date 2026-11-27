/**
 * Static analysis guard — project-level check: state-change-verified.
 *
 * THE INCIDENT (board tasks 5895c980 and c96e8791). The harness gate's
 * ``promote()`` ran ``claude.exe install <version>``, which swaps the
 * launcher in ``~/.local/bin``. When the install hung and was killed
 * mid-swap the launcher was gone, and ``promote()`` never looked: it did
 * not check the launcher existed afterwards and had nothing to put back.
 * The operator, 2026-10-07: "this cannot stand".
 *
 * THE RULE. A STATE CHANGE is a function whose name LEADS with one of
 * :data:`LIFECYCLE_VERBS` (install, swap, deploy, restart, promote and
 * their kin), as its first camel or snake word, AND that performs an
 * effect: following bare-name calls and relative ``ns.fn`` calls
 * transitively (:func:`reachEffect`), it reaches a primitive, or a call
 * through a hooks object to a name one of the package's effect seams is
 * exposed by. A hooks read such as ``hooks.readText`` does not count.
 * Every state change must:
 *
 *   * VERIFY the resulting state: reach a call whose name starts with
 *     ``verify``, ``check`` or ``probe``, or contains ``exists``;
 *   * RESTORE the previous state on failure: reach a call whose name
 *     starts with ``restore``, ``rollback``, ``roll_back`` or ``revert``
 *     from under an ``if``/``else``, a conditional expression, a
 *     ``catch``, a ``finally`` or a ``switch`` case.
 *
 * Both may be reached through the same following. A function that leads
 * with one of the verbs and changes nothing should not be named for an
 * action. The rule reads ``src`` and ``scripts``, never test code, with
 * no allow-list. The Python guard's ``state_change.py`` and API's
 * ``libs/monorepo_guards`` carry the same definition.
 */

import * as path from "path";
import ts from "typescript";

import { followed, ownCalls, reachEffect, reachable } from "./effect-graph.js";
import type { Effect } from "./effect-graph.js";
import {
  isRestoreName,
  isVerifyName,
  leadingLifecycleVerb,
} from "./effect-primitives.js";
import {
  buildIndex,
  descendants,
  functionName,
  isFunctionNode,
  isTestPath,
  nameChain,
} from "./effect-modules.js";
import type { PackageIndex, TsModule } from "./effect-modules.js";
import { seamCensus, seamEffect } from "./effect-seams.js";
import type { GuardIO, Violation } from "./types.js";

/** Rule name reported on violations. */
export const STATE_CHANGE_RULE = "state-change-verified";

/**
 * The final name of a call's callee.
 *
 * Args:
 *   call: A call.
 *
 * Returns:
 *   ``fn`` for ``fn(...)`` and ``x.fn(...)``, or an empty string.
 */
function calleeName(call: ts.CallExpression | ts.NewExpression): string {
  const chain = nameChain(call.expression);
  return chain?.[chain.length - 1] ?? "";
}

/**
 * Every call in a function that runs only on some paths.
 *
 * Args:
 *   fn: The function.
 *
 * Returns:
 *   Each call under an ``if``/``else`` branch, a conditional expression's
 *   arms, a ``catch``, a ``finally`` or a ``case``/``default`` clause.
 */
function conditionalCalls(fn: ts.FunctionLikeDeclaration): readonly (ts.CallExpression | ts.NewExpression)[] {
  const branches: ts.Node[] = [];
  for (const node of descendants(fn)) {
    if (ts.isIfStatement(node)) {
      branches.push(node.thenStatement, ...(node.elseStatement === undefined ? [] : [node.elseStatement]));
    } else if (ts.isConditionalExpression(node)) {
      branches.push(node.whenTrue, node.whenFalse);
    } else if (ts.isTryStatement(node)) {
      branches.push(...(node.catchClause === undefined ? [] : [node.catchClause]), ...(node.finallyBlock === undefined ? [] : [node.finallyBlock]));
    } else if (ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      branches.push(node);
    }
  }
  return branches.flatMap((branch) => [
    ...(ts.isCallExpression(branch) || ts.isNewExpression(branch) ? [branch] : []),
    ...descendants(branch).filter(
      (node): node is ts.CallExpression | ts.NewExpression =>
        ts.isCallExpression(node) || ts.isNewExpression(node),
    ),
  ]);
}

/**
 * Whether a function, or anything the graph follows from it, makes a
 * call whose name passes a test.
 *
 * Args:
 *   index: The package.
 *   module: The module defining it.
 *   fn: The function.
 *   test: :func:`isVerifyName` or :func:`isRestoreName`.
 *
 * Returns:
 *   The answer.
 */
function reachesNamed(
  index: PackageIndex,
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
  test: (name: string) => boolean,
): boolean {
  return reachable(index, module, fn).some(([, node]) =>
    ownCalls(node).some((call) => test(calleeName(call))),
  );
}

/**
 * Whether a function reaches a restore from a conditional branch.
 *
 * Args:
 *   index: The package.
 *   module: The module defining it.
 *   fn: The function.
 *
 * Returns:
 *   True when a conditional call is restore-named, or leads to a function
 *   that reaches one.
 */
function restoresOnFailure(index: PackageIndex, module: TsModule, fn: ts.FunctionLikeDeclaration): boolean {
  return reachable(index, module, fn).some(([owner, node]) =>
    conditionalCalls(node).some((call) => {
      if (isRestoreName(calleeName(call))) {
        return true;
      }
      const target = followed(index, owner, call, true);
      return target !== undefined && reachesNamed(index, target[0], target[1], isRestoreName);
    }),
  );
}

/**
 * Every name an effect seam of the package is exposed by.
 *
 * Args:
 *   index: The package.
 *
 * Returns:
 *   Function, bundle field and module binding names.
 */
function effectNames(index: PackageIndex): ReadonlySet<string> {
  return new Set(
    seamCensus(index).seams.flatMap((seam) =>
      seamEffect(index, seam) === undefined
        ? []
        : [...seam.callNames, ...seam.fields, ...seam.hookNames],
    ),
  );
}

/**
 * Report every state change that does not verify and restore.
 *
 * Args:
 *   rootDir: The package root.
 *   workspaceRoot: The repository root violations are spelled against.
 *   scanDirs: The scan directories, relative to ``rootDir``.
 *   io: Injectable filesystem operations.
 *
 * Returns:
 *   One violation per state change missing either obligation.
 */
export function checkStateChangeVerified(
  rootDir: string,
  workspaceRoot: string,
  scanDirs: readonly string[],
  io: GuardIO,
): readonly Violation[] {
  const index = buildIndex(rootDir, scanDirs, io);
  const names = effectNames(index);
  const violations: Violation[] = [];
  for (const module of index.modules.filter((each) => !isTestPath(each.path, index.root))) {
    for (const node of descendants(module.source)) {
      const change = stateChangeOf(index, module, node, names);
      const missing = change === undefined ? [] : missingObligations(index, module, change.fn);
      if (change === undefined || missing.length === 0) {
        continue;
      }
      const source = module.source;
      violations.push({
        file: path.relative(workspaceRoot, module.path),
        line: source.getLineAndCharacterOfPosition(change.fn.getStart(source)).line + 1,
        rule: STATE_CHANGE_RULE,
        text:
          `${change.name} changes state (${change.verb}, through ${change.effect.chain.join(" -> ")}) ` +
          `but does not ${missing.join(" and does not ")}; a function that changes nothing ` +
          "should not lead with the verb (board task c96e8791)",
      });
    }
  }
  return violations;
}

/** A function the rule judges, and why. */
interface StateChange {
  readonly fn: ts.FunctionLikeDeclaration;
  readonly name: string;
  readonly verb: string;
  readonly effect: Effect;
}

/**
 * Whether a node is a state change, and how.
 *
 * Args:
 *   index: The package.
 *   module: The module it sits in.
 *   node: Any node.
 *   names: The names the package's effect seams are exposed by.
 *
 * Returns:
 *   The function, its name, the verb it leads with and the effect it
 *   reaches, or ``undefined``.
 */
export function stateChangeOf(
  index: PackageIndex,
  module: TsModule,
  node: ts.Node,
  names: ReadonlySet<string>,
): StateChange | undefined {
  if (!isFunctionNode(node)) {
    return undefined;
  }
  const name = functionName(node);
  const verb = name === undefined ? undefined : leadingLifecycleVerb(name);
  if (name === undefined || verb === undefined) {
    return undefined;
  }
  const effect = reachEffect(index, module, node, names, true);
  return effect === undefined ? undefined : { fn: node, name, verb, effect };
}

/**
 * What a state change lacks.
 *
 * Args:
 *   index: The package.
 *   module: The module defining it.
 *   fn: The function.
 *
 * Returns:
 *   The missing obligations, empty when it meets both.
 */
function missingObligations(
  index: PackageIndex,
  module: TsModule,
  fn: ts.FunctionLikeDeclaration,
): readonly string[] {
  return [
    ...(reachesNamed(index, module, fn, isVerifyName)
      ? []
      : ["verify the resulting state (a verify*, check*, probe* or *exists* call)"]),
    ...(restoresOnFailure(index, module, fn)
      ? []
      : [
          "restore the previous state on failure (a restore*, rollback* or revert* call " +
            "under an if, catch or finally)",
        ]),
  ];
}
