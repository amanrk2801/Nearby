import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/** Shared type-aware rules. `root` is the package directory (import.meta.dirname). */
export function base(root) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', '.expo/**', 'expo-env.d.ts'] },
    {
      files: ['**/*.ts', '**/*.tsx'],
      extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir: root },
      },
      rules: {
        // Structured logging only: console output bypasses log redaction.
        'no-console': 'error',
        // NestJS modules are often empty decorated classes.
        '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
        // Nest declares its options as classes but documents passing plain objects.
        '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      },
    },
    prettier,
  );
}

export const reactNative = [reactHooks.configs.flat.recommended];
