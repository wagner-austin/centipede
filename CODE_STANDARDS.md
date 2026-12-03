# Code standards — the review rubric

The bar a change in this workspace is held to, written so it can be **checked
against a diff**. `CLAUDE.md` says how to work here and `ARCHITECTURE_RULES.md`
carries the per-subsystem invariants; this file is neither. It is the list a
reviewer — human or the audit manager — reads a `git show` against.

**Per repository.** A repo that wants to be reviewed to a bar puts a
`CODE_STANDARDS.md` at its root. The manager reads the one belonging to the
repo a closure names; a repo without one is reviewed against nothing and the
verdict says so rather than borrowing another repo's bar.

## What this is NOT

It is not a second linter. Where a package has the harness — ruff, mypy
`strict` with `disallow_any_expr`, `scripts/guard.py`, 100% branch coverage —
**the tooling owns the mechanical rules and is more reliable than any reader**.
A review that re-reports what `make check` already refuses is noise.

This rubric earns its place on the two things tooling cannot see:

1. code in packages that have no such harness yet, and
2. the judgment items at the bottom, which no linter expresses.

A finding is an **observation**, never an accusation. A closure is not false
because its diff has a standards finding. Say what you saw and let the author
answer — the audit's whole credibility rests on not manufacturing findings.

## The harness a package must SHIP

The section above says the tooling owns the mechanical rules "where a package
has the harness". That is a description, not permission. **A new package grows
one**, modelled on the repos that already have it — otherwise it is compliant
by having nothing to check it, which is the vacuous-green failure this file
warns about one section down.

- `Makefile` and `pyproject.toml` matching the sibling repos. Do not invent a
  layout; copy the nearest one that works. (`pyproject.toml` is never edited
  without the operator — it invalidates the lock hash. `poetry add` for deps.)
- `scripts/guard.py`, and the guards run during `make lint`.
- ruff and mypy cover **`src`, `tests` AND `scripts`** — all three. A test file
  outside the type checker is where `Any` goes to live, and it is the file most
  likely to assert something false.
- pytest with `xdist` and coverage over **`src` and `scripts`**, at 100%
  statements and branches.
- Capture output as `make check 2>&1 | tail -100` and read the OUTPUT: the
  pipeline's status is `tail`'s, so a failing `make check` exits 0 through it.

## Mechanical — visible in the diff itself

Typing, both languages:

- No `Any` / `any`. No `cast`, no `as Foo`, no `object` cast.
- No `# type: ignore`, no `@ts-ignore` / `@ts-expect-error`, no `# noqa`.
- No `.pyi` stubs, no `.d.ts` hand-written for first-party code.
- **No type alias, including the implicit one.** `X: TypeAlias = ...` is
  the spelling everyone recognises; `Status = Literal["queued", "done"]`,
  `Handler = Callable[[Request], Awaitable[Response]]` and
  `Access = Open | Headers` at module level are the same alias without the
  annotation, and the checker treats them as one. A closed set of words
  becomes a `StrEnum` (validated with `require_member`, looked up with
  `find_member`), a call shape becomes a `Protocol`, and a union of existing
  types is written out at each use. **Enforced for Python:
  `implicit-type-alias`** (`mcp-shared-py/src/mcp_shared_py/guard/rules/implicit_type_alias.py`,
  board tasks 1374feba and f386ec94), which fails `make lint` on a
  module-level assignment, annotated or not (`NAME: Final = ...` is the
  same alias), of a generic subscript, a `|` union of types, or a ctypes
  type built at runtime (`ctypes.POINTER(c_uint32)`, `CFUNCTYPE(...)`,
  `c_char * 64`); ctypes caches each of those, so write it at its use and
  `isinstance` sees the same class. It does not read function or class
  bodies, or a bare rename (`Foo = Bar`); a reviewer still reads those.
  **The TypeScript half:** no `type X = ...` declaration of any shape, a
  rename, a union, a generic, a function type or an indexed access. A closed
  set of strings becomes a string `enum` (validated with mcp-shared
  `requireMember` / `isMember`, and `z.enum(TheEnum)` at a zod edge); a
  record shape becomes an `interface`; a call shape becomes an `interface`
  with a call signature; a discriminated union becomes an enum `kind` plus
  one named interface per arm. A union or an indexed access is written
  inline where it is used (`A | B`, `(typeof TUPLE)[number]`), or read off
  the declaration that owns it (`Params["field"]`, `Parameters<Fn>[0]`).
  **Enforced for TypeScript: `no-type-alias`**
  (`mcp-shared/src/guard/rules/typescript-bans.ts`, board task 34f7c8ba),
  which fails `make lint` on the declaration line of every alias in `src`,
  `tests` and `scripts`, with no allow-list. It reads code only, so a comment
  or a string quoting an old alias passes.
- Every `TypedDict` field `ReadOnly`; every TypedDict gets an encode and a
  decode; every decode validates through `require_*` / `extract_*`.
- Parse at the edge. JSON, `argparse`, TOML and ASGI scopes are edges: assign
  to an explicit `object` annotation, then validate. Never trust, never
  `dict[str, Any]`.
- Dynamic import: `getattr` result is annotated with the Protocol **at the
  assignment**, so the annotation overrides the `Any`. Use
  `__import__("module")` + `getattr(mod, "ClassName")` assigned straight to
  the Protocol type; never leave the binding as `Any` for a later line to
  narrow.
- No `if TYPE_CHECKING:`. A type that only exists to the checker is a type the
  runtime cannot validate, and the import it hides is the one that breaks a
  clean clone.
- **Redis:** module-level helpers or a Protocol. Never reference a generic
  `Redis[Any]` — the client's own generics are how `Any` re-enters a strict
  module through the back door.
- **TOML:** convert the untyped mapping into a `TypedDict` before use — not a
  dataclass. Same encode/decode/`require_*` contract as any other edge.
- **Recursive JSON:** framework validators (Pydantic and friends) do not
  express these without widening. Parse with `json.loads()`, assign
  immediately to the recursive `TypeAlias`, then validate with internal
  `_decode*` / `_load_json*` functions. The recursion is the reason to hand-roll
  the decode, and the only reason.

Failure handling:

- No fallback, no "best effort", no back-compat shim, no legacy path.
- **No `try`/`except` to recover, soften or default.** Design so the failure
  is visible in the name, the docstring and the test expectations, then let it
  propagate. A `try` around a *question* (does this sha resolve?) is the tell
  that the callee should have returned data instead of raising.
- Specific traceable error codes with human messages. One generic error that
  cannot say which source broke is a defect.
- **No change goes unverified** (operator, 2026-10-07: "this cannot stand",
  after the harness gate killed a hung `claude.exe install` mid-swap and
  left no launcher, board task 5895c980). A function or script whose name
  leads with install, swap, deploy, restart, promote or upgrade, and that
  reaches an effect (a process, ssh, the network, a file swap, a service),
  must reach a call that verifies the state it leaves (a name leading with
  verify, check or probe, or holding exists) and, under an `if`,
  `except`/`catch` or `finally`, a call that puts the previous state back
  (restore, rollback or revert). Read the previous state before changing anything: a restore with
  nothing captured is not one. The rule files are `state-change-verified`,
  `mcp-shared/src/guard/state-change.ts` and
  `mcp-shared-py/src/mcp_shared_py/guard/rules/state_change.py` (board task
  c96e8791). A reviewer checks that the verification reads the real result and the
  restore puts back what was read, which a name cannot prove.

Tests:

- No mocks. Dependency injection through `_test_hooks` (services, private) or
  `testing.py` (libs, public). Production wires the real implementation at
  startup; tests swap it. No call site branches on which is installed.
- No weak assertions — `toBeDefined`, `toBeTruthy`, `not.toThrow`,
  `expect.any`, bare `assert x`.
- 100% statements **and branches**, `src` and `scripts`.
- A test must exercise the real code. An unstubbed seam should **raise**, so a
  test that covers less than it claims fails instead of passing.
- **No fake stands alone** (operator, 2026-10-07: "i thought qe banned
  fakes? ok sounds like we need to enforce a fake ana cross the entire mcps
  and ai cooridnation sysyem"). A fake through a seam stays the way to test
  without mocks, but every EFFECT SEAM, one whose real implementation reaches
  a process, ssh, the network, a file swap or a service, has a REAL TWIN: a
  test that runs that real implementation, not a fake installed in its
  place, and at least one test that makes it fail the way the world fails
  it, by a timeout, a nonzero exit, a kill, or the exception a service, a
  file or the network raises. A quick command that succeeds is not a twin of
  an installer, and raising on bad input is not a failure of the world. The
  rule files are `effect-seam-twin`, `mcp-shared/src/guard/effect-seam.ts`
  and `mcp-shared-py/src/mcp_shared_py/guard/rules/effect_seam.py` (board
  task c96e8791). A reviewer checks that the failing twin asserts what the code does with the
  failure, not only that something threw.
- **A real-client test shows what only the real thing can** (operator,
  2026-11-18: "some of those tests seem kinda pointless tbh."): real wiring,
  event loop or exit; a unit test's claim moves to a unit test, related
  claims share one start, and no test sleeps through a production delay.
- **The edit loop grows with the change** (operator, 2026-11-18: "not grow
  as the codebase grows."): it reruns tests whose recorded run touched a
  changed class or file, plus new, changed and unrecorded ones, saying how
  many and why; the merge gate still runs every test.

Tests that prove the task (operator, 2026-11-05, `CODING_PROMPT.md`'s
section of that name). Each rule names the board task enforcing it; until it
lands, the reviewer grades the rule by reading the diff.

- **Every test is seen to fail first.** A diff that adds or changes a test
  beside a change to `src` carries a test that fails against the parent
  commit's `src`. A test that passes there does not test the change. The
  reviewer asks of each new test: what in this diff turns it red when
  reverted? Enforcement: the fleet runs the new tests at the parent and
  fails on any that pass (board task 8c8dfa18).
- **Coverage stays required; mutation is optional.** The operator's
  2026-12-02 amendment in `CODING_PROMPT.md` applies to MCPs, API and
  Centipede. Required validation must finish within five minutes, with
  existing coverage thresholds. Exhaustive mutation is not a prerequisite
  of `make check`. Use explicit targeted mutation diagnostics when useful
  for important logic, and report their scope and survivors. An omitted
  run must never be reported as zero surviving mutants. Fix slow and
  redundant tests without moving required checks outside the time budget.
- **Expected values come from outside the code under test**: worked by hand,
  cited from a published source, read off real data, or computed by a
  simpler reference, never pasted from the output of the function it checks.
  Enforcement: a guard fails `make lint` on a long expected literal in a test
  (a digest, a block of several lines, a many-digit float) whose line names
  none of those four origins; a false note is a finding (board task
  dae4fde5).
- **Properties beside examples.** Every encode and decode pair has a
  round-trip property test over generated inputs (decode of encode returns
  the value; decode refuses what encode never produces), with the input
  strategy built once in the shared testing module, not per test. Other
  invariants a diff introduces (an ordering, a bound, an idempotence) get a
  property too. Examples stay for named edge cases. Enforcement: a guard
  naming each pair without one (board task 4b2348e2).
- **A wrong test is claimed, never weakened.** A diff that deletes a test,
  loosens an assertion (an exact expectation replaced by a weaker matcher, an
  expected value removed), or adds a skip or an only marker, names an upheld
  test claim for that test. A test claim names the test, what it demands and
  the evidence against it, and is judged by a session other than the
  claimant; until upheld the test stands and the code changes. Moving or
  renaming a test with its assertions intact is not a weakening.
  Enforcement: the claim and its verdict on the board (board task 14528e74)
  and a commit guard reading them (031b2072).
- **A task that bounces gets its acceptance tests from someone else.** On a
  task an audit reopened twice, a session that never held it writes them
  from the task's text, one per criterion, each failing while its criterion
  is false, and the worker never weakens them. Enforcement: the second
  reopen files the handover (board task 9796227b).

Integration tests that challenge assumptions (operator, 2026-11-14;
`CODING_PROMPT.md`, "And integration tests that challenge assumptions"):

- **Identify and challenge the connecting assumptions.** For changed behavior,
  name the placement, dimensional, unit, environmental, freshness and shared
  input assumptions it relies on, as applicable. Require real integration
  cases that violate them: supported changes propagate to all affected
  results, and unsupported states are explicitly rejected. Include concrete
  counterexamples and generated properties; defaults alone do not suffice.
- **Exercise the production sequence.** A test must not manually recompute,
  refresh or synchronize state to conceal a missing application step. Invoke
  analysis/export immediately after edits. If freshness is a documented
  precondition, require rejection of stale state at the production boundary.
- **Read back the delivered artifact.** Verify reports and acceptance against
  actual saved/reopened output from the real implementation. Check that
  coupled geometry, mass, clearance and other reported values share the same
  input revision, using independent expectations or invariants, explicit
  units and justified tolerances. Comparing two calls to the same calculation
  or checking only nominal parameters is not independent validation.
- **Require a meaningful red, then green.** Evidence names reproduction
  inputs, command, source revision and failing output before the fix, then
  the same test passing after it. Import, syntax, collection and infrastructure
  failures do not demonstrate the intended behavioral defect. Run the
  required regression and coverage checks after the repair, with targeted
  mutation diagnostics when useful.
- **Grade scope as well as percentages.** Identify untested assumptions and
  requirements. Coverage measures execution and mutation measures detection
  of exercised faults; neither proves completeness, scientific validity or
  physical qualification. These criteria require integration evidence and
  review; no new automated guard is claimed by this documentation change.

Structure:

- No placeholder, no duplicate, no "refactor TODO".
- Lift, don't fork: search `mcp-shared/` (TS) and `mcp-shared-py/` (Python) by
  function name before writing a helper.
- **Direct dependency injection, and a layered architecture.** Factories build
  focused services and inject them; a module does not reach out for its own
  collaborators. The layers are what make the seams real — DI through a seam
  that spans the whole program is a global with extra steps.
- Google-style docstrings with `Args:`, `Returns:`, `Raises:`.
- A Protocol must match the real API's signature, including how it fails.
- **Clear separation of concerns, no monolithic files: 400 to 600 lines is
  the ceiling, tests included** (operator, 2026-09-19). One file carries one
  concern. A new concern gets its own module and its own test file; a file
  already past the ceiling is not grown further, and the reviewer reads a
  diff that appends to one as the defect it is. Before the first edit,
  `wc -l` every file you will touch. **Enforced: `file-length`**
  (`mcp-shared/src/guard/file-length.ts` for TypeScript,
  `mcp-shared-py/src/mcp_shared_py/guard/rules/file_length.py` for Python;
  board task 650f9665, landed 2026-09-20). The ceiling is one constant per
  language and an architecture test keeps the two equal; what it enforces,
  rendered from both guards:

<!-- enforced:file-length -->
_Rendered from `mcp-shared-py/src/mcp_shared_py/guard/rules/file_length.py`, `mcp-shared/src/guard/file-length.ts` by `make instructions`; `make lint` fails on any edit made here, so change the code and render again._
- `make lint` fails for any `src`, `tests` or `scripts` file over 600 lines (`FILE_LENGTH_CEILING`, the `file-length` guard rule), naming the path and its count, with no allow-list. A file of exactly that many lines passes.
<!-- /enforced:file-length -->

## PowerShell — none left (operator, 2026-10-25)

*"but for typescript and for ps1"* (`CODING_PROMPT.md`, last section) bound
every rule above to PowerShell while the fleet had Windows nodes. On
2026-10-25 the operator ruled *"no windows shit anymore"*, and board task
5b040fdb deleted every PowerShell file this workspace tracked, with the
harness that held them to this bar. **Enforced:** maketools'
`test_the_workspace_tracks_no_windows_script`
(`packages/maketools/tests/test_austinpc_host_scripts_retired.py`) fails on
any tracked `.ps1`, `.psm1`, `.psd1`, `.bat` or `.cmd` file. A reviewer
reads a new Windows script as the defect it is, not as a script missing its
rules.

## Judgment — visible in the diff, not decidable by a linter

These are what a reviewer is actually for.

- **Is the predicate right, or is there an exemption list?** An exemption list
  is an admission the predicate is wrong. A rule that had to name a file to
  keep passing should have been sharpened instead.
- **Does a new guard have a subject, and is it proved to FIRE?** A guard
  asserted only against clean code has never been seen to work, and one whose
  subject was deleted passes forever while guarding nothing.
- **Could this pass while doing nothing?** The failure this workspace produces
  most is a check that reports success because it examined nothing — an
  extractor that matches no rows, a queue consumer whose queue is empty, a
  scheduled task exiting 0 with no work found. If a diff adds something that
  can be vacuously green, say so.
- **Is a committed file's dependency committed?** A barrel re-exporting from an
  untracked module compiles on the author's machine forever and in no clone.
  (Enforced since `98933fec` at push and in CI; still worth an eye.)
- **Does it widen a public surface it did not need to?**
- **Does the test fail if the behaviour regresses**, or only if it crashes?
- **Would each check turn red if the promise it maps were false?** For every
  clause a task or a docstring promises, name the test or check line that
  fails when that clause is removed. A clause with no such line is
  unproved however green the suite is; it is the shape most audit reopens
  take (operator, 2026-11-05: "how do we know the tests are correvt ?").
