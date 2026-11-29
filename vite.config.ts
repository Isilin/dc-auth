import { configDefaults, defineConfig } from 'vite-plus';

// https://viteplus.dev/config/ — format, lint and tests of the whole
// workspace; each package bundles itself (`vp pack` in its folder).
export default defineConfig({
  // Pre-commit hook (.vite-hooks): formats and lints the staged files.
  staged: {
    '*': 'vp check --fix',
  },
  lint: {
    plugins: ['oxc', 'typescript', 'unicorn'],
    jsPlugins: [
      {
        name: 'vite-plus',
        specifier: 'vite-plus/oxlint-plugin',
      },
    ],
    categories: {
      correctness: 'warn',
    },
    env: {
      builtin: true,
      node: true,
      es2026: true,
    },
    ignorePatterns: [
      '**/dist',
      '**/node_modules',
      '**/*.d.ts',
      'coverage',
      // Other checkouts of the project (git worktrees).
      '.claude/**',
    ],
    rules: {
      'no-console': 'warn',
      'no-debugger': 'warn',
      'no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: true,
          varsIgnorePattern: '^_',
        },
      ],
      'typescript/no-explicit-any': 'warn',
      'typescript/consistent-type-imports': 'warn',
      'typescript/consistent-type-definitions': ['warn', 'interface'],
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {
    semi: true,
    singleQuote: true,
    trailingComma: 'all',
    printWidth: 80,
    tabWidth: 2,
    endOfLine: 'lf',
    sortPackageJson: false,
    sortImports: {
      groups: [
        ['builtin', 'external'],
        ['parent', 'sibling', 'index', 'style'],
        'unknown',
      ],
    },
    ignorePatterns: [
      '**/node_modules',
      '**/dist',
      'coverage',
      // Written by release-please.
      '**/CHANGELOG.md',
      '.release-please-manifest.json',
      '.claude/**',
    ],
  },
  test: {
    include: [
      'apps/**/*.test.ts',
      'packages/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    exclude: [...configDefaults.exclude, '.claude/**'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
