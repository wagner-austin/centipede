/**
 * TypeScript-level bans.
 *
 * Rules in this module ban language-level escape hatches
 * (``@ts-ignore`` / ``@ts-expect-error`` / ``@ts-nocheck`` /
 * angle-bracket type assertions / ``eslint-disable`` /
 * ``v8 ignore``) plus the rule that refuses every type alias
 * declaration.
 *
 * Patterns are split with string concatenation so this file (which
 * documents each escape hatch by name in its own source) does not
 * self-match. The workspace-wide guard-directory exemption in
 * :const:`GUARD_MODULE_PATH_EXEMPT` covers the remaining accidental
 * matches (docstrings + message text).
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** TypeScript-level ban rules, ordered for the aggregator. */
export const TYPESCRIPT_BAN_RULES: readonly GuardRule[] = [
  {
    name: "no-ts-ignore",
    pattern: new RegExp("@ts-" + "ignore"),
    message: "Do not use @ts-" + "ignore",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    name: "no-ts-expect-error",
    pattern: new RegExp("@ts-" + "expect-error"),
    message: "Do not use @ts-" + "expect-error",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    name: "no-ts-nocheck",
    pattern: new RegExp("@ts-" + "nocheck"),
    message: "Do not use @ts-" + "nocheck",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    name: "no-type-assertion-angle",
    pattern: /<[A-Z]\w+>\s*\w/,
    message: "Do not use angle-bracket type assertions",
    // An angle-bracket assertion is a language construct, so a match
    // inside a comment or a string literal is a false positive by
    // construction: the rule reads code with comments and literals
    // blanked. It matched a docstring recording an IIS error page's
    // own <TITLE> markup on 2026-09-24 (board task 3fd64bc5), and the
    // only way to land that commit was to reword the evidence.
    codeOnly: true,
  },
  {
    name: "no-eslint-" + "disable",
    pattern: new RegExp("eslint-" + "disable"),
    message: "Do not use eslint-" + "disable comments",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    name: "no-v8-" + "ignore",
    pattern: new RegExp("v8 " + "ignore"),
    message: "Do not use v8 " + "ignore coverage exclusions",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // The operator's directive, verbatim in CODING_PROMPT.md: "no
    // type alias" (board task 34f7c8ba). Every `type X = ...`
    // declaration is refused, whatever its right-hand side: a rename,
    // a union, a generic, a function type, an indexed access, a
    // mapped composition. This replaced two narrower rules that each
    // banned one shape (a single-identifier rename, a function type)
    // and so let every other alias through.
    //
    // Each shape has a declared replacement: a closed set of strings
    // is a string enum validated with mcp-shared ``requireMember``; a
    // record shape is an interface; a function type is an interface
    // with a call signature; a union or an indexed access is written
    // inline where it is used, or read off the declaration that owns
    // it (``Params["field"]``, ``Parameters<Fn>[0]``).
    //
    // The pattern anchors on the declaration's own line, so a
    // multi-line union is reported where it opens. Code only: a
    // comment or a string quoting an old alias is not a declaration.
    //
    // No allowlist.
    name: "no-type-alias",
    pattern: new RegExp(
      "^\\s*(?:export\\s+)?(?:declare\\s+)?" + "type" + "\\s+\\w+\\s*(?:<.*>)?\\s*=",
    ),
    message:
      "Do not declare a " + "type alias. Use a string enum for a closed set of strings, an interface for a record shape or (with a call signature) a function type, and write a union or an indexed access inline where it is used.",
    pathScope: /(?:^|[/\\])(?:src|tests|scripts)[/\\]/,
    codeOnly: true,
  },
];
