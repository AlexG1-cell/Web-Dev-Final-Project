// ESLint configuration, in flat config form.
//
// The version create-next-app scaffolded used the FlatCompat shim from @eslint/eslintrc,
// which crashes against eslint-config-next 16. Version 16 ships real flat configs, so we
// import them directly and skip the shim entirely.

import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  // Next's recommended rules, including the Core Web Vitals checks.
  ...nextCoreWebVitals,
  // The TypeScript rules on top.
  ...nextTypescript,
  {
    // Files that should never be linted: dependencies, build output, and generated types.
    ignores: ["node_modules/**", ".next/**", "out/**", "build/**", "next-env.d.ts"],
  },
];

export default eslintConfig;
