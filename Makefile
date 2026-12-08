.PHONY: hooks lint types lint-rules test mutation check probe probe-fleet _check-unbudgeted build lift-refresh trees-import

# Coverage reuse is supplied only by the browser recipe, never by the caller's environment.
unexport CENTIPEDE_NODE_COVERAGE

# The repo's scripts are TypeScript modules, each exporting `main(root)`. Node cannot import them as they
# stand (their imports name `.js` files), so each is bundled to .scratch/ first, packages left external
# so they resolve from node_modules, and its `main` is called on the repo root: the shape idle's and
# slime's Makefiles use for the same lifted scripts.
bundle-script = npx esbuild scripts/$(1).ts --bundle --platform=node --format=esm --packages=external --outfile=.scratch/$(1).mjs --log-level=warning
run-script = node --input-type=module -e "const m = await import('./.scratch/$(1).mjs'); process.exitCode = await m.main(process.cwd());"

# Types, the lifted eslint rules, every lifted file against lift-lock.json, then the lifted guard over
# src, tests and scripts. Nothing here writes to the tree except .scratch/.
# The types and the eslint rules are independent, and the rules are typed (eslint.base.js reads
# tsconfig.json), so each builds the same program: they run side by side, each target's output kept
# whole, and either failing fails lint (centipede board task 86fd7e56).
lint:
	$(MAKE) --no-print-directory -j2 -Otarget types lint-rules
	$(call bundle-script,lift-lock)
	$(call run-script,lift-lock)
	$(call bundle-script,repo-guard)
	$(call run-script,repo-guard)

types:
	npx tsc --noEmit

lint-rules:
	npx eslint "src/**/*.ts" "tests/**/*.ts" "scripts/**/*.ts" "*.config.ts" --max-warnings=0

# Collect full-source coverage once from the focused cases. Long walking regressions still run in
# this required target, with every simulated frame and assertion, without recounting coverage on
# thousands of repeated ticks. No source file or coverage threshold is excluded.
# vitest.config.ts owns the disjoint project paths; CLI exclusions do not reach every child project.
# Each project collects part of the same whole-source report. Only the merged report can enforce
# its thresholds: the final command reads the unchanged four 100% gates from vitest.config.ts.
# Separate processes make a failed Node stage stop before Chromium starts; Vitest 5's cancellation
# does not prevent a later browser sequence group from starting.
COLLECT_COVERAGE = --coverage --coverage.thresholds.statements=0 --coverage.thresholds.branches=0 --coverage.thresholds.functions=0 --coverage.thresholds.lines=0 --reporter=verbose --reporter=blob
test:
	npx playwright install chromium
	rm -rf .scratch/test-reports .scratch/node-coverage
	npx vitest run --project node $(COLLECT_COVERAGE) --outputFile.blob=.scratch/test-reports/node.json --coverage.reporter=json-summary --coverage.reportsDirectory=.scratch/node-coverage
	CENTIPEDE_NODE_COVERAGE=.scratch/node-coverage/coverage-summary.json npx vitest run --project browser --project browser-lifecycle $(COLLECT_COVERAGE) --outputFile.blob=.scratch/test-reports/browser.json --coverage.reporter=json
	npx vitest --merge-reports=.scratch/test-reports --coverage
	npx vitest run --project walks --reporter=verbose

# The shared StrykerJS mutation step over the src lines this commit adds against origin/main, run from
# the MCPs companion checkout beside this one (mcp-shared/src/mutation, MCPs board task ebf8750b), so no
# copy of it lives here. No maketools check lock runs this check, so the step runs in fleet mode
# (MCPs board task 38dc65fb), reports its duration diagnostically without a whole-run cutoff, and sizes
# StrykerJS from the fleet project centipede's registry row. maketools' mutation-tests chooses its
# tests, those the commit adds or changes and those beside each changed source, with
# scripts/make/project-roots.json declaring this repository one project at its root. Every mutant that
# survives fails this explicitly requested diagnostic, never the required check.
MCPS ?= ../MCPs
mutation:
	$(MCPS)/node_modules/.bin/tsx $(MCPS)/mcp-shared/scripts/mutation.ts fleet --fleet-project centipede $(MCPS)/packages/maketools/scripts/run.py mutation-tests

check:
	python3 $(MCPS)/packages/maketools/scripts/run.py check-budget
	@echo "=== ALL CHECKS PASSED ==="

# Diagnostic quick-probe targets (MCPs board task fbda6232): `make probe TESTS=<filter>`
# compiles TypeScript and runs only the targeted Vitest files without coverage or lint;
# `make probe-fleet TESTS=<filter>` stages and submits to the dedicated probe lane.
probe:
	python3 $(MCPS)/packages/maketools/scripts/run.py probe

probe-fleet:
	python3 $(MCPS)/packages/maketools/scripts/run.py probe-fleet

# Install the tracked hooks directory so every clone enforces the main-only push gate (MCPs board task a9bfa92f).
hooks:
	git config core.hooksPath .githooks

_check-unbudgeted: hooks lint test

# The page and its bundle into dist/, for the phone.
build:
	npx vite build

# Download the scanned trees Poly Haven serves (scripts/tree-scans.ts), check each file's pinned md5,
# and write the trunk meshes, their textures and src/assets/trees/lock.json (scripts/trees-import.ts).
trees-import:
	$(call bundle-script,trees-import)
	$(call bundle-script,tree-scans)
	node --input-type=module -e "const r = await import('./.scratch/trees-import.mjs'); const s = await import('./.scratch/tree-scans.mjs'); process.exitCode = await r.main(process.cwd(), s.TREE_SCANS, s.BARK_DETAIL);"

# Re-verify every lifted file against each upstream at a named, published revision and rewrite
# lift-lock.json: `make lift-refresh REVISIONS=mcps=<sha>,slime=<sha>,idle=<sha>`. Every upstream is
# named on every refresh (scripts/lift-refresh.ts).
lift-refresh:
	$(call bundle-script,lift-refresh)
	$(call bundle-script,lift-manifest)
	node --input-type=module -e "const r = await import('./.scratch/lift-refresh.mjs'); const m = await import('./.scratch/lift-manifest.mjs'); process.exitCode = await r.main(process.cwd(), '$(REVISIONS)', m.UPSTREAMS);"
