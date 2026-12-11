/**
 * Lint: strict TypeScript ESLint rules applied to every TypeScript file this repository holds.
 */
import { baseConfig } from "./eslint.base.js";

export default [{ ...baseConfig, files: ["src/**/*.ts", "tests/**/*.ts", "scripts/**/*.ts", "*.config.ts"] }];
