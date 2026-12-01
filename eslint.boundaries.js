// Package boundaries (ADR-0001): a package is used only through its public entry points.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Nearest directory with a package.json, i.e. the workspace package a file belongs to. */
function packageRoot(file) {
  let dir = dirname(file);
  while (dir !== dirname(dir)) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  return dir;
}

const noRelativeCrossPackage = {
  meta: { type: 'problem', messages: { cross: 'Do not reach into another package with a relative path; depend on it and import its public entry point.' } },
  create(context) {
    const own = packageRoot(context.filename);
    const check = (node) => {
      const spec = node.source?.value;
      if (typeof spec !== 'string' || !spec.startsWith('.')) return;
      const target = packageRoot(resolve(dirname(context.filename), spec, 'x'));
      // the workspace root holds only shared config (this file, tsconfig.base.json), not a package's internals
      if (target !== own && !existsSync(resolve(target, 'pnpm-workspace.yaml'))) context.report({ node: node.source, messageId: 'cross' });
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check };
  },
};

// UI building blocks come from @books/ui (ADR-0006): outside packages/ui, no native select, dialog or popover.
const HAND_ROLLED = new Set(['select', 'dialog', 'popover', 'popoverTarget', 'popovertarget', 'popoverTargetAction']);
const uiFromBooksUi = {
  meta: { type: 'problem', messages: { ui: '"{{name}}" makes a hand-rolled control; use the component from @books/ui, or add it there with the shadcn CLI (ADR-0006, AGENTS.md "UI components").' } },
  create(context) {
    if (context.filename.replaceAll('\\', '/').includes('/packages/ui/')) return {};
    const report = (node, name) => context.report({ node, messageId: 'ui', data: { name } });
    return {
      JSXOpeningElement(node) {
        if (node.name.type === 'JSXIdentifier' && HAND_ROLLED.has(node.name.name)) report(node, node.name.name);
      },
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && HAND_ROLLED.has(node.name.name)) report(node, node.name.name);
      },
    };
  },
};

export default {
  plugins: { boundaries: { rules: { 'no-relative-cross-package': noRelativeCrossPackage, 'ui-from-books-ui': uiFromBooksUi } } },
  rules: {
    'boundaries/no-relative-cross-package': 'error',
    'boundaries/ui-from-books-ui': 'error',
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { group: ['@books/*/src', '@books/*/src/**', '@books/*/scripts/**'], message: 'Import a package through its public entry point (see its package.json "exports").' },
        ],
      },
    ],
  },
};
