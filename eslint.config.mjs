import tseslint from "typescript-eslint";
export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "build/**",
      "dist/**",
      "release/**",
      ".tools/**",
    ],
  },
  ...tseslint.configs.recommended,
);
