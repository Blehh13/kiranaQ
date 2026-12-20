import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: ["**/node_modules/**", "**/.next/**", "**/.expo/**", "**/dist/**", "**/android/**", "**/.data/**", "**/next-env.d.ts", "**/test-results/**", "**/playwright-report/**", "apps/web/public/**", "solver/**"] },
  ...next,
  ...ts,
  { settings: { next: { rootDir: "apps/web/" }, react: { version: "19.3" } } },
  {
    files: ["**/*.{ts,tsx,mts}"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      "@typescript-eslint/no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
      "react-hooks/exhaustive-deps": "error",
      // These describe what the React Compiler can optimise. Neither app uses the compiler.
      "react-hooks/set-state-in-effect": "off", "react-hooks/preserve-manual-memoization": "off", "react-hooks/refs": "off", "react-hooks/immutability": "off", "react-hooks/incompatible-library": "off",
      // Signing in, signing out and changing role reload the page on purpose, so nothing from the previous session stays in memory.
      "@next/next/no-location-assign-relative-destination": "off",
      // Proof photos are private and come from an authorised route, which the image optimiser cannot read.
      "@next/next/no-img-element": "off",
    },
  },
  // React Native screens are not web pages.
  { files: ["apps/mobile/**"], rules: { "@next/next/no-html-link-for-pages": "off", "jsx-a11y/alt-text": "off", "react/no-unescaped-entities": "off", "@typescript-eslint/no-require-imports": "off" } },
  { files: ["**/test/**"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
];
export default config;
