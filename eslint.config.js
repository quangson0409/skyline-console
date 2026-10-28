import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

// Console (src/) only: audit-proxy/ and backup-scheduler/ are separate Node services.
export default [
  { ignores: ['dist', '.build-*', 'node_modules', 'audit-proxy', 'backup-scheduler', 'mockups', 'public'] },
  {
    files: ['src/**/*.{js,jsx}'],
    // ported code carries disable comments for rules this config does not enable
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: '18.3' } },
    plugins: { react, 'react-hooks': reactHooks },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react/prop-types': 'off',
      'react/display-name': 'off',
      'react/no-unescaped-entities': 'off',
      'no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^React$' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // browser globals that look like ordinary variables: a missing local/prop named like this would pass
      // no-undef and fail at runtime (e.g. `model` when Topology JSX was moved into its own components)
      'no-restricted-globals': [
        'error',
        ...['model', 'name', 'status', 'event', 'length', 'parent', 'top', 'self', 'origin', 'closed', 'find', 'external', 'history', 'location', 'screen', 'open', 'close', 'print', 'stop', 'scroll', 'focus', 'blur', 'frames', 'opener', 'toolbar', 'menubar'],
      ],
    },
  },
  {
    files: ['src/**/*.test.{js,jsx}', 'scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
];
