.PHONY: lint test check build lift-refresh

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

check: lint test
	@echo "=== ALL CHECKS PASSED ==="

# The page and its bundle into dist/, for the phone.
build:
	npx vite build

# Re-verify every lifted file against each upstream at a named, published revision and rewrite
# lift-lock.json: `make lift-refresh REVISIONS=mcps=<sha>,slime=<sha>,idle=<sha>`. Every upstream is
# named on every refresh (scripts/lift-refresh.ts).
lift-refresh:
	$(call bundle-script,lift-refresh)
	$(call bundle-script,lift-manifest)
	node --input-type=module -e "const r = await import('./.scratch/lift-refresh.mjs'); const m = await import('./.scratch/lift-manifest.mjs'); process.exitCode = await r.main(process.cwd(), '$(REVISIONS)', m.UPSTREAMS);"
