.PHONY: lint test test-timing mutation check build lift-refresh trees-import

# The repo's scripts are TypeScript modules, each exporting `main(root)`. Node cannot import them as they
# stand (their imports name `.js` files), so each is bundled to .scratch/ first, packages left external
# so they resolve from node_modules, and its `main` is called on the repo root: the shape idle's and
# slime's Makefiles use for the same lifted scripts.
bundle-script = npx esbuild scripts/$(1).ts --bundle --platform=node --format=esm --packages=external --outfile=.scratch/$(1).mjs --log-level=warning
run-script = node --input-type=module -e "const m = await import('./.scratch/$(1).mjs'); process.exitCode = await m.main(process.cwd());"

# Types, the lifted eslint rules, every lifted file against lift-lock.json, then the lifted guard over
# src, tests and scripts. Nothing here writes to the tree except .scratch/.
lint:
	npx tsc --noEmit
	npx eslint "src/**/*.ts" "tests/**/*.ts" "scripts/**/*.ts" "*.config.ts" --max-warnings=0
	$(call bundle-script,lift-lock)
	$(call run-script,lift-lock)
	$(call bundle-script,repo-guard)
	$(call run-script,repo-guard)

# Every test, Node and Chromium, with coverage held at 100% of src and scripts (vitest.config.ts).
test:
	npx playwright install chromium
	npx vitest run --coverage

# The cases that time the game's own code, *.timing.test.ts, under vitest.timing.config.ts: no coverage
# and no mutation instrumentation slows the code they time. check runs them before test, so the fleet's
# verdict reads its test count off the whole suite's summary, the last one printed.
test-timing:
	npx playwright install chromium
	npx vitest run --config vitest.timing.config.ts

# The shared StrykerJS mutation step over the src lines this commit adds against origin/main, run from
# the MCPs companion checkout beside this one (mcp-shared/src/mutation, MCPs board task ebf8750b), so no
# copy of it lives here. No maketools check lock runs this check, so the step is lease-bounded: it holds
# itself to MUTATION_BOUND_SECONDS, below the fleet lease, and sizes StrykerJS from the fleet project
# centipede's registry row. maketools' mutation-tests chooses its tests, those the commit adds or
# changes and those beside each changed source, with scripts/make/project-roots.json declaring this
# repository one project at its root. Every mutant that survives fails the check.
MCPS ?= ../MCPs
MUTATION_BOUND_SECONDS := 900
mutation:
	$(MCPS)/node_modules/.bin/tsx $(MCPS)/mcp-shared/scripts/mutation.ts lease-bounded --bound-seconds $(MUTATION_BOUND_SECONDS) --fleet-project centipede $(MCPS)/packages/maketools/scripts/run.py mutation-tests

check: lint test-timing test mutation
	@echo "=== ALL CHECKS PASSED ==="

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
