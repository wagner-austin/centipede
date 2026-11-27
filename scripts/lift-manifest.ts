/**
 * What this repository lifts, and from which upstream.
 *
 * THREE UPSTREAMS. The shared discipline (the guard, the validators, the
 * coding standards, the lint rules) lives in the corvis workspace,
 * ``wagner-austin/MCPs``. The seeded generator, the hash and the
 * platform's Chromium flags were written for the slime game and live in
 * ``wagner-austin/slime``. The lift tooling itself, which checks every
 * lifted file against the lock, lives in ``wagner-austin/idle``, the
 * first repository to lift from two upstreams. Copying any of it and
 * editing it here would be a fork; lifting each from its home, pinned to
 * a published commit there, keeps one copy of every line and has a
 * change made where the code lives, then lifted again.
 *
 * This file is this repository's own: its interfaces are the ones the
 * lifted ``lift-check.ts`` and ``lift-lock.ts`` read, declared exactly as
 * idle declares them, and its data is what centipede lifts.
 *
 * Every lifted file sits at the same path here as it does in its home
 * package, so a relative import inside it resolves unchanged.
 */

/** Paths lifted whole from one home package, at the same relative paths. */
export interface LiftedPackage {
  /** The package's directory in its upstream, or ``"."`` for its root. */
  readonly home: string;
  /** Files and directories lifted from it. */
  readonly paths: readonly string[];
}

/** One lifted excerpt: our file holds, from ``start`` to its end, text found verbatim upstream. */
export interface LiftedExcerpt {
  /** Our file holding the excerpt. */
  readonly ours: string;
  /** The home package. */
  readonly home: string;
  /** The home package's file the excerpt must appear in. */
  readonly theirs: string;
  /** The excerpt's first characters, locating it in our file. */
  readonly start: string;
}

/** One upstream repository and everything lifted from it. */
export interface LiftUpstream {
  /** The name the lock records this upstream under. */
  readonly name: string;
  /** The git remote a refresh fetches the pinned revision from. */
  readonly remote: string;
  /** Whole files and directories. */
  readonly lifted: readonly LiftedPackage[];
  /** Excerpts. */
  readonly excerpts: readonly LiftedExcerpt[];
}

/** The corvis workspace: the guard, the validators, the standards and the lint rules. */
export const MCPS_UPSTREAM: LiftUpstream = {
  name: "mcps",
  remote: "https://github.com/wagner-austin/MCPs.git",
  lifted: [
    {
      home: "fiesta",
      paths: [
        "src/overlay/AnalogJoystick.ts",
        "src/overlay/Joystick.ts",
        "src/overlay/SkillButton.ts",
        "src/overlay/CursorState.ts",
        "src/overlay/dom-wiring.ts",
        "src/overlay/input-lifecycle.ts",
        "src/overlay/_test_hooks.ts",
        "src/services/HapticService.ts",
        "src/services/HapticPatterns.ts",
        "src/services/_test_hooks.ts",
        "src/services/production-hooks.ts",
        "src/boot/fullscreen.ts",
        "tests/overlay/AnalogJoystick.test.ts",
        "tests/overlay/Joystick.test.ts",
        "tests/overlay/SkillButton.test.ts",
        "tests/overlay/CursorState.test.ts",
        "tests/services/HapticPatterns.test.ts",
        "tests/services/HapticService.test.ts",
        "tests/overlay/input-lifecycle.browser.test.ts",
        "tests/boot/_camera-pointer-command.ts",
        "tests/production-hooks.browser.test.ts",
      ],
    },
    {
      // The guard's runner and the validators, with exactly their import closure inside mcp-shared and
      // every test of it that reaches nothing else: the rest of src/guard is the monorepo's own CLIs
      // (contract hashes, dist freshness, pushed type checks), which import modules outside the guard.
      home: "mcp-shared",
      paths: [
        "src/error-format.ts",
        "src/guard/allowlists.ts",
        "src/guard/catch-arms.ts",
        "src/guard/effect-failure.ts",
        "src/guard/effect-graph.ts",
        "src/guard/effect-modules.ts",
        "src/guard/effect-primitives.ts",
        "src/guard/effect-seam-shapes.ts",
        "src/guard/effect-seams.ts",
        "src/guard/effect-seam.ts",
        "src/guard/effect-twin.ts",
        "src/guard/file-length.ts",
        "src/guard/fs-walk.ts",
        "src/guard/rules/browser-and-files.ts",
        "src/guard/rules/canonical-writers-registry.ts",
        "src/guard/rules/canonical-writers-state-machines.ts",
        "src/guard/rules/canonical-writers-tenancy.ts",
        "src/guard/rules/corvis-tool-server.ts",
        "src/guard/rules/database.ts",
        "src/guard/rules/error-handling.ts",
        "src/guard/rules/gateway-proposals-writer.ts",
        "src/guard/rules/harness-build-writer.ts",
        "src/guard/rules/http-and-process.ts",
        "src/guard/rules/index.ts",
        "src/guard/rules/lifecycle.ts",
        "src/guard/rules/meetings-and-parsers.ts",
        "src/guard/rules/test-hygiene.ts",
        "src/guard/rules/tool-response-contract.ts",
        "src/guard/rules/typescript-bans.ts",
        "src/guard/runner.ts",
        "src/guard/source-lexing.ts",
        "src/guard/state-change.ts",
        "src/guard/types.ts",
        "src/guard/wire-test.ts",
        "src/validation/dates.ts",
        "src/validation/decode-result.ts",
        "src/validation/identifiers.ts",
        "src/validation/index.ts",
        "src/validation/jsonb.ts",
        "src/validation/members.ts",
        "src/validation/nullable.ts",
        "src/validation/predicates.ts",
        "src/validation/register-numbers.ts",
        "src/validation/require.ts",
        "tests/_closed-port.ts",
        "tests/error-format.test.ts",
        "tests/guard/_effect-tree.ts",
        "tests/guard/_test-helpers.ts",
        "tests/guard/allowlists.test.ts",
        "tests/guard/catch-arms.test.ts",
        "tests/guard/effect-failure.test.ts",
        "tests/guard/effect-graph.test.ts",
        "tests/guard/effect-modules.test.ts",
        "tests/guard/effect-primitives.test.ts",
        "tests/guard/effect-seam-shapes.test.ts",
        "tests/guard/effect-seams.test.ts",
        "tests/guard/effect-seam.test.ts",
        "tests/guard/effect-twin.test.ts",
        "tests/guard/file-length.test.ts",
        "tests/guard/rules/browser-and-files.test.ts",
        "tests/guard/rules/canonical-writers/account-phone-numbers.test.ts",
        "tests/guard/rules/canonical-writers/api-keys.test.ts",
        "tests/guard/rules/canonical-writers/audit-verdict.test.ts",
        "tests/guard/rules/canonical-writers/fleet-dispatch.test.ts",
        "tests/guard/rules/canonical-writers/gateway-proposals.test.ts",
        "tests/guard/rules/canonical-writers/harness-build.test.ts",
        "tests/guard/rules/canonical-writers/operator-asks.test.ts",
        "tests/guard/rules/canonical-writers/registry-and-skills.test.ts",
        "tests/guard/rules/canonical-writers/session-ledger.test.ts",
        "tests/guard/rules/canonical-writers/sms-texts.test.ts",
        "tests/guard/rules/canonical-writers/task-deliveries.test.ts",
        "tests/guard/rules/canonical-writers/tenancy.test.ts",
        "tests/guard/rules/canonical-writers/waiting-state.test.ts",
        "tests/guard/rules/canonical-writers/wiki-and-tasks.test.ts",
        "tests/guard/rules/canonical-writers/worker-setups.test.ts",
        "tests/guard/rules/corvis-tool-server.test.ts",
        "tests/guard/rules/database/pool-and-fakes.test.ts",
        "tests/guard/rules/database/sql-shape.test.ts",
        "tests/guard/rules/error-handling.test.ts",
        "tests/guard/rules/http-and-process.test.ts",
        "tests/guard/rules/index.test.ts",
        "tests/guard/rules/lifecycle.test.ts",
        "tests/guard/rules/meetings-and-parsers.test.ts",
        "tests/guard/rules/test-hygiene.test.ts",
        "tests/guard/rules/tool-response-contract.test.ts",
        "tests/guard/rules/typescript-bans.test.ts",
        "tests/guard/runner.test.ts",
        "tests/guard/source-lexing.test.ts",
        "tests/guard/state-change.test.ts",
        "tests/guard/wire-test.test.ts",
        "tests/validation/dates.test.ts",
        "tests/validation/decode-result.test.ts",
        "tests/validation/jsonb.test.ts",
        "tests/validation/members.test.ts",
        "tests/validation/nullable.test.ts",
        "tests/validation/predicates.test.ts",
        "tests/validation/register-numbers.test.ts",
        "tests/validation/require.test.ts",
      ],
    },
    { home: ".", paths: ["CODING_PROMPT.md", "CODE_STANDARDS.md", "eslint.base.js"] },
  ],
  excerpts: [],
};

/**
 * The slime game: the held-key set, the seeded generator and its normal sample, the string hash, the
 * tree generator with its canopies, shapes and block record, the grass blade, and Chromium's GPU flags.
 */
export const SLIME_UPSTREAM: LiftUpstream = {
  name: "slime",
  remote: "https://github.com/wagner-austin/slime.git",
  lifted: [
    {
      home: ".",
      paths: [
        "src/client/held-keys.ts",
        "src/client/grass-blade.ts",
        "tests/client/grass-blade.test.ts",
        "src/world/random.ts",
        "tests/world/random.test.ts",
        "src/world/hash.ts",
        "tests/world/hash.test.ts",
        "src/world/prop-blocks.ts",
        "tests/world/prop-blocks.test.ts",
        "src/world/tree-shapes.ts",
        "tests/world/tree-shapes.test.ts",
        "src/world/tree-canopy.ts",
        "tests/world/tree-canopy.test.ts",
        "src/world/tree-gen.ts",
        "tests/world/tree-gen.test.ts",
        "scripts/chromium-launch.ts",
      ],
    },
  ],
  excerpts: [],
};

/**
 * The idle game: the lift tooling, the repository guard's runner and the report writer they share, and
 * its test that the browser project launches Chromium with exactly slime's flags for the platform.
 */
export const IDLE_UPSTREAM: LiftUpstream = {
  name: "idle",
  remote: "https://github.com/wagner-austin/idle.git",
  lifted: [
    {
      home: ".",
      paths: [
        "scripts/lift-check.ts",
        "scripts/lift-lock.ts",
        "scripts/lift-refresh.ts",
        "scripts/repo-guard.ts",
        "scripts/report-writer.ts",
        "scripts/_test_hooks.ts",
        "tests/scripts/lift-check.test.ts",
        "tests/scripts/_lift-fixtures.ts",
        "tests/scripts/lift-lock.test.ts",
        "tests/scripts/lift-refresh.test.ts",
        "tests/scripts/repo-guard.test.ts",
        "tests/scripts/report-writer.test.ts",
        "tests/scripts/_recording-writer.ts",
        "tests/repo/chromium-launch.test.ts",
      ],
    },
  ],
  excerpts: [],
};

/** Every upstream, in the order the lock records them. */
export const UPSTREAMS: readonly LiftUpstream[] = [MCPS_UPSTREAM, SLIME_UPSTREAM, IDLE_UPSTREAM];
