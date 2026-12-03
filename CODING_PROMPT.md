# The coding prompt — verbatim, as the operator gives it

**Read this before you write code. It is the operator's own text, reproduced
exactly.** He has been pasting it into every coding session by hand; this file
exists so he does not have to, and so every session gets the same words rather
than one session's summary of them.

**Relationship to the other two documents, so none of them drifts:**

- **This file is the SOURCE.** It is the operator's instruction, verbatim. If it
  and another document disagree, this one is right and the other is stale.
- `CODE_STANDARDS.md` is the **review rubric** — the same bar restated so it can
  be checked against a `git show` by a reviewer or the audit manager. It is not
  a second copy to edit in parallel; it is the graded form.
- `CLAUDE.md` is **how to work here** — the workspace's operating rules, which
  point at both.

**The variations he appends.** When the work is TypeScript, the operator
appends one line: *"but for typescript of course"*. On 2026-09-26, pasting this
whole prompt into a session, he ended it with *"but for typescript and for
ps1"*: every rule below binds PowerShell as well, whether a script is written
by hand or rendered from Python or TypeScript. What each rule means in
PowerShell is the PowerShell section of `CODE_STANDARDS.md`; why he said it is
the last section here.

---

You have full read and write permissions and terminal permissions, use powershell -Command for the command make check with Select-Object -Last 100, and the patch tool for code changes. Lets ensure that our changes are reliable, robust, and deliberate for the implementation. that it is complete and entire. not a quick fix or hack, but a properly integrated solution. i want to make sure we are preventing drift and make sure we are reducing future tech debt. i want to make sure we are using strong, strict typing with clean, immutable typed dicts, full guaranteed types, and  internal, typed encoder, and no use of "any" and no use of "casts" and no use of "type: ignore", and no explicit any, and no shims, and no stubs, and no pyi files.

I want to make sure we are keeping the codebase dry, consistent, standardized, and modular. ensure we are running make check to catch issues and adding proper unit and integration tests to get to 100% test coverage for statements and branches. no fallback, no "best effort", no back compat, no try/except, We design APIs so that it’s clear where things can fail (e.g. via naming, docstrings, and test expectations), but we don’t catch those exceptions in the core logic to recover, soften, or “best-effort” anything. Every TypedDict needs encode/decode functions, every decode needs require_* validation, every module needs _test_hooks.py, no mocks in tests, no weak assertions. Test must test actual code.

Core code and tests remain 100% strict. No Any, object cast, type: ignore, .pyi, or noqa. Exception handling is explicit and propagates failures (no best‑effort). specific traceable error codes and human messages instead of one generic. For redis, use module‑level helpers or a Protocol to avoid referencing generic Redis[Any]. For TOML: no type_checking; convert untyped dicts into TypedDict (no dataclasses) before use. For JSON with recursive types: bypass framework validation (e.g., Pydantic), parse manually with json.loads(), assign immediately to recursive TypeAlias, then validate with internal _decode*/_load_json* functions.

Proper direct dependency injection architecture. Proper factories that creates focused services and injects them. The architecture should be layered.

For ASGI/framework boundaries: define Protocol for minimal interface (e.g., async def body() -> bytes), avoid dict[str, Any] in ASGI scopes. Parse at the edge, validate immediately, propagate as strict types. We can do direct assignment to the Protocol type. The pattern is: 1. Use __import__("module_name") instead of import module  2. Use getattr(mod, "ClassName") but assign directly to Protocol type 3. The type annotation overrides the Any from getattr. When using getattr on dynamically imported modules, always annotate the variable directly with the Protocol type at assignment time. Do not leave the type as Any.

have production code set the hooks to the real implementations at startup, and tests set them to fakes. That way there's no conditional - just call the hook directly

Services/: _test_hooks.py - Internal hooks for dependency injection (underscore = private). Libs/: testing.py - Public test utilities exported for consumers to use .

Use: Google style docstrings with a concise summary, followed by sections for Args:, Returns:, Raises:, clearly formatted, and including type information.

No Agents.

________________________________________________

lets be sure to add the proper makefile, and pyproject, and testing harness, like the other repos, and the scripts/guard.py, like the other repos. and then ensuring that we follow the same strictness as the other repos. and that our linting and mypy covers src, tests and scripts, and that the guards run during make lint, and that they cover the src, scripts, and tests. and that we have pytest with xdist with coverage, for src and for scripts.

______________________________________________

No placeholder code, no duplicates, keep the codebase dry, no fallbacks, no refactor TODO, no back compat, no legacy code, no type alias, no type checking.

Ensure that the protocol matches the real API signature
Lift don't fork, enforce patterns via guards, integration tests, and NO FAKE TESTS.

---

## And the standing directive, sent separately

The operator also sends this during a session, and it is restated here because
it is the clause most often applied to work already in flight:

> I want to ensure no back compat shims, no thin wrappers, no fallbacks, no
> legacy code, no type alias.

In `~/PROJECTS/API` every clause of that is enforced by a named guard rule —
`hook-fallback-dispatch`, `shim-compatibility-marker`, `passthrough-alias`,
`qr-legacy-validators`, `typealias-forbidden`. See that repo's
`CODE_STANDARDS.md` for the full map. **Cite the rule, do not paraphrase the
directive into a new one.**

## And the file-size rule, added to this prompt 2026-09-19

The operator gave this in review, after a session grew three files already
past the ceiling instead of making a module, and asked for it to be part of
this prompt going forward. His words:

> one of our rules is clear separation of concerns, no monolithic files
> (400 - 600 lines) tests included.

So: one file, one concern, 400 to 600 lines at most, source and tests alike.
A new concern is a new module with its own test file. A file already past the
ceiling is not grown; `wc -l` what you will touch before the first edit.
The enforcement is the `file-length` guard rule
(`mcp-shared/src/guard/file-length.ts`,
`mcp-shared-py/src/mcp_shared_py/guard/rules/file_length.py`; board task
650f9665, landed 2026-09-20): `make lint` fails for any src, tests or scripts
file over 600 lines, naming the path and its count, with no allow-list.

## And PowerShell, added 2026-09-26

The operator gave this after a CORVIS stick set up a freshly installed machine
(lavender) and its PowerShell failed seven ways that one real run would have
caught, in scripts no test had ever executed. His words, the same day, in
order:

> and we need a proper testing snd litning and gaurd harness for ps1. no
> exceptjons.

> no more of this bullshit. proper testing for everhcsingke script

> but for typescript and for ps1

So a PowerShell script is code under this prompt like any other, with no
exception for a script that is "only glue", "only a scheduled task" or "only
rendered": strict mode and stop-on-error, failures that propagate with a named
error, injection through scriptblock parameters instead of mocks, tests that
execute the real script to 100% of its commands and branches, a clean
PSScriptAnalyzer run, and the 600-line ceiling. A script another language
renders is executed by the same harness, not compared as text. The graded form
is `CODE_STANDARDS.md`; the harness that enforces it in all three repositories
is board task 1cce6a7d.

## And real twins for every fake, added 2026-10-07

The operator gave this after the harness gate (board task 5895c980) killed a
hung `claude.exe install` mid-swap and left the launcher directory with no
`claude.exe`, so every texted session failed. Its suite stood at 100 percent
because every test reached the installer through a `_test_hooks` seam with a
fake, exactly as this prompt asks, and nothing ran the real installer
failing or checked the launcher afterwards. His words, the same day, in
order:

> i thought qe banned fakes? ok sounds like we need to enforce a fake ana
> cross the entire mcps and ai cooridnation sysyem

> ok so do we need to update the code standards too? this cannot stand

So the line above that says tests set the hooks to fakes still stands, and
it no longer stands alone. It binds two things, in every language here,
PowerShell included:

- **No fake stands alone.** Every seam whose real implementation reaches the
  world outside the process (a process, ssh, the network, a file swap, a
  service) has a real twin: a test that runs that real implementation, not
  a fake in its place, and at least one such test makes it fail the way the
  world fails it, by a timeout, a nonzero exit or a kill. A quick command
  that succeeds is not a twin of an installer.
- **No change goes unverified.** A function that installs, swaps, deploys,
  restarts, promotes or upgrades something checks the state it leaves
  behind, and puts the previous state back when the change fails.

The graded form is `CODE_STANDARDS.md`. The rules are `effect-seam-twin` and
`state-change-verified` in the shared guard libraries for TypeScript and
Python (board task c96e8791), and `PS-EFFECT-SEAM-TWIN` and
`PS-STATE-CHANGE-VERIFIED` in the PowerShell harness (board task 31c1669d),
each failing `make lint` with no allow-list.

## And tests that prove the task, added 2026-11-05

The operator gave this after asking why the research room's closures kept
bouncing at audit. Nearly every bounce was held at the check review: a check
that stayed green while the clause it mapped was false, such as a file
substring standing in for a behaviour, a clause no line measured, or a guard
the auditor wrote forbidden code past (board task 3b18c6eb was reopened four
times on that last one). `make check` was green every time. It proves the
code passes its own tests; it cannot prove the tests prove the task. His
words, the same day, in order:

> ok, so how do we catch code thst is wrong or tests that codify bad code?
> sshould a different session write the tests?

> i am wodmering tho, how do we know the tests are correvt ?

> yes. lets do it. i want mutation across mcps and api. can we do that ? and
> we also want to validate our tests. and what if a test os wrong can rhe ai
> raise a claim ahainst the test? and we are validaitng peoperties instead of
> single examples. lets also updatw the code prompt and standards with our
> new code standards plz

> that way all future code will be written cleaner.

So a test is held to the same bar as the code it tests, in every language
here:

- **Every test is seen to fail first.** A new or changed test is run against
  code that lacks the behaviour it tests, and fails, before it passes. A test
  that has never been red has never been seen to work.
- **Mutation is an optional diagnostic.** The 2026-12-02 amendment below
  supersedes the original mandatory mutation rule for MCPs, API and
  Centipede. Use targeted mutation when it helps assess important logic;
  required validation keeps coverage and finishes within five minutes.
  Report the chosen scope and surviving mutants honestly. An omitted
  mutation run is not evidence of zero survivors.
- **Expected values come from outside the code under test**: worked by
  hand, taken from a published source, read off real data, or produced by a
  simpler reference implementation. A value copied from what the code
  printed records what the code does, right or wrong, and proves nothing.
- **Properties beside examples.** An invariant is tested as a property over
  generated inputs, not one example: every encode and decode pair round-trips
  (decode of encode gives back the value) and decode refuses what encode
  never produces. Examples stay, for the named edge cases a property would
  only find by luck.
- **A wrong test is claimed, never weakened.** No change deletes, loosens,
  skips or rewrites a test to make itself pass. A test that demands the
  wrong behaviour is disputed by a test claim naming the test, what it
  demands, and the evidence that says otherwise (the task's text, a source,
  real data); a session other than the claimant judges it. Until a claim is
  upheld the test stands and the code changes.
- **A task that bounces gets its acceptance tests from someone else.** The
  session that misreads a task writes the misreading into its code and its
  tests alike, and `make check` then confirms the misreading. When an audit
  sends a task back the second time, a session other than its worker writes
  its acceptance tests from the task's text, one per criterion, each failing
  while its criterion is false, before the worker continues.

The graded form is `CODE_STANDARDS.md`. The enforcement is filed in room
coordination, one task per mechanism: mutation for MCPs TypeScript
(a48b5236), MCPs Python (fec5851c) and API (e52e5148); each new test proved
red at its parent commit on the fleet (8c8dfa18); a source note required
beside every long expected literal in a test (dae4fde5); round-trip property tests
for every encode and decode pair (4b2348e2); test claims recorded and judged
on the board (14528e74); a guard refusing a commit that weakens a test
without an upheld claim (031b2072); and the second-reopen handover of
acceptance tests (9796227b). Until each lands, the reviewer grades its rule
by reading the diff.

## And integration tests that challenge assumptions, added 2026-11-14

The operator requested this after real FreeCAD reproductions exposed a
clearance pass for a battery intersecting its shell, stale analysis after a
spreadsheet edit, and wind drag ignoring an edited air density. Existing
coverage and scoped mutation checks had passed. His words:

> We need integration tests that deliberately
> break assumptions: move parts, change
> environmental inputs, analyze immediately
> after edits, and compare reports against the
> actual exported geometry. Those tests should
> demonstrate each failure before we fix it., can ae also update the coxe standsrds with thos? please read snd then uodste them.

This extends the tests-that-prove-the-task rules above across languages and
repositories; CAD is the motivating example, not the only application:

- **Test the assumptions at integration boundaries.** Identify assumptions
  about placement, dimensions, units, environment, state freshness and shared
  inputs that connect components. Deliberately violate them through the real
  entry point. Supported changes must update every affected result;
  unsupported states must be explicitly rejected, never silently calculated
  under an assumption that no longer holds. Include named counterexamples
  and generated properties where applicable.
- **Do not repair the state in the test for the application.** Exercise
  edit-then-analyze and edit-then-export directly, without a test-only
  recompute, cache refresh or synchronization that hides a missing production
  step. Where freshness is a caller precondition, prove the production
  boundary rejects stale state rather than returning a favorable result.
- **Check the artifact actually delivered.** Generate, save and reopen or
  read back the real output. Compare reports and acceptance decisions with
  that artifact's geometry, values and state, not just defaults or another
  call to the same calculation. Geometry, mass, clearance and other coupled
  outputs must describe the same input revision. Use independent expected
  values or invariants with stated units and justified tolerances.
- **Prove the defect before repairing it.** Keep the failing integration
  test and the reproduction inputs, command, code revision and output. It
  must reach the real behavior and fail for the intended assertion or
  rejection mismatch; an import, syntax, collection or infrastructure error
  is not that evidence. Run the same test after the fix, alongside the
  required regression and coverage checks, and any targeted mutation
  diagnostics chosen for the change.
- **Do not equate software checks with physical truth.** Review which
  assumptions and requirements the tests cover and which remain unverified.
  Full coverage and mutation kills do not prove missing validation exists,
  a scientific model is valid, or hardware has passed physical testing.

The graded form is `CODE_STANDARDS.md`. These are integration-test and
review obligations; this amendment does not claim that a new automated
guard has been implemented.

## Five-minute required validation, added 2026-12-02

The operator explicitly replaced exhaustive mandatory mutation testing
across MCPs, API and Centipede after multi-hour validation blocked delivery:

> across all three:
> - Keep coverage.
> - Remove exhaustive mutation testing from mandatory validation.
> - Use targeted mutation testing when it helps assess important logic.
> - Fix slow and redundant tests so the entire required check finishes within five minutes.

This supersedes the mandatory mutation requirement above. Coverage remains
required at the existing thresholds. The five-minute limit applies to the
complete required check, including required browser and integration tests;
moving required work into an uncounted background run does not satisfy it.
Mutation tools remain available through explicit commands. Optimize slow
and redundant tests while preserving their meaningful behavioral assertions.
