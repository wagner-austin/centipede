/**
 * Lint: the MCPs workspace's shared TypeScript rules (~/PROJECTS/MCPs/eslint.base.js), copied because
 * this repository stands alone, plus this repository's guards: no file over 600 lines, no try/catch
 * (failures propagate, never softened), and no mocks or spies in tests (tests run the real code).
 */
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";

export default [
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "scripts/**/*.ts", "*.config.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { project: "./tsconfig.json", sourceType: "module" },
    },
    plugins: { "@typescript-eslint": tsPlugin },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/explicit-function-return-type": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "max-lines": ["error", { max: 600, skipBlankLines: false, skipComments: false }],
      "no-restricted-syntax": ["error",
        { selector: "TryStatement", message: "TRY_FORBIDDEN: failures propagate to the boundary; never catch to recover or soften." },
        { selector: "TSAsExpression:not([typeAnnotation.typeName.name='const'])", message: "CAST_FORBIDDEN: no casts." },
        { selector: "TSTypeAliasDeclaration", message: "TYPE_ALIAS_FORBIDDEN: a closed set of strings is a string enum, a record or function type is an interface, a union is written inline." }],
      "no-restricted-properties": ["error",
        { object: "vi", property: "mock", message: "MOCK_FORBIDDEN: tests run the real code." },
        { object: "vi", property: "fn", message: "MOCK_FORBIDDEN: tests run the real code." },
        { object: "vi", property: "spyOn", message: "MOCK_FORBIDDEN: tests run the real code." },
        { object: "vi", property: "stubGlobal", message: "MOCK_FORBIDDEN: tests run the real code." }],
    },
  },
];
