import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['frontend/src/**/*.{js,jsx}'],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  { files: ['frontend/test/**/*.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['frontend/vite.config.js'], languageOptions: { globals: globals.node } },
];
