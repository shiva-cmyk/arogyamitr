import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

import noRawText from './eslint-rules/no-raw-text.js'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    files: ['scripts/**/*.{js,mjs}', 'eslint-rules/**/*.js', 'tests/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  // Every user-visible string in the UI goes through i18next (see
  // src/locales/README.md); this keeps new hard-coded text out.
  {
    files: ['src/pages/**/*.{js,jsx}', 'src/components/**/*.{js,jsx}', 'src/routes.jsx'],
    plugins: { local: { rules: { 'no-raw-text': noRawText } } },
    rules: { 'local/no-raw-text': 'error' },
  },
])
