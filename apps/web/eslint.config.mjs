import js from "@eslint/js";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import eslintConfigPrettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

/**
 * ESLint flat config (ESLint 9). Composition, in order:
 *   1. ignores
 *   2. JS recommended
 *   3. Next.js core-web-vitals (React + a11y + Next rules)
 *   4. Next.js TypeScript (typescript-eslint parser + rules)
 *   5. Prettier LAST — turns off all formatting rules so ESLint and Prettier
 *      never fight (formatting is Prettier's job).
 *
 * Pinned to ESLint 9 (not 10) because eslint-config-next's bundled plugins
 * (import / react / jsx-a11y) do not yet declare ESLint 10 support.
 */
export default tseslint.config(
  {
    ignores: [".next/**", "out/**", "next-env.d.ts", "src/generated/**"],
  },
  js.configs.recommended,
  ...nextCoreWebVitals,
  ...nextTypescript,
  eslintConfigPrettier,
);
