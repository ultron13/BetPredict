import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'

export default [
  // .claude and .agents hold installed agent skills (vendored tooling, not app code).
  { ignores: ['dist', 'coverage', 'node_modules', '.playwright-mcp', 'public/data', 'research_notes', '.claude', '.agents'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // JSX identifiers are not seen by core no-unused-vars without the react plugin.
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]|^_', argsIgnorePattern: '^_|^[A-Z]' }],
    },
  },
]
