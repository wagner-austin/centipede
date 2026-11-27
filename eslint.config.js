/**
 * Lint: the corvis workspace's shared TypeScript rules, lifted verbatim from MCPs as eslint.base.js
 * (pinned in lift-lock.json), applied to every TypeScript file this repository holds. The rest of the
 * discipline (no type aliases, no mocks or weak assertions, no silent catch arms, the 600-line
 * ceiling) is the lifted guard's, which `make lint` runs through scripts/repo-guard.ts.
 */
import { baseConfig } from "./eslint.base.js";

export default [{ ...baseConfig, files: ["src/**/*.ts", "tests/**/*.ts", "scripts/**/*.ts", "*.config.ts"] }];
