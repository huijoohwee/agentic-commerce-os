// The package carries React once: inside the browser artifact that Agentic Base builds and that works alone. The other
// prebuilt views import React from it, and Graph's view also takes Base's table view from it. Nothing else is imported.
export const BASE_MODULE = './agentic-base-data-view.js';
const staticImport = /import\{[^{}]*\}from"\.\/agentic-base-data-view\.js";/gu;

export function assertOnlyBaseImport(text, message) {
  const rest = text.replace(staticImport, '');
  if (rest === text || /\bimport\s*(?:\(|['"]|[^;\n]*?\bfrom\s*['"])|\bexport\b[^;\n]*?\bfrom\s*['"]/u.test(rest)) throw Error(message);
}

// Bundler plugin: `import … from 'react-dom/client'` reads reactRuntime['react-dom/client'] of Base's artifact.
export const reactFromBase = { name: 'react-from-base', setup(plugin) {
  const namespace = 'react-from-base';
  plugin.onResolve({ filter: /^(?:react|react-dom|react-dom\/client|react\/jsx-runtime|base:react)$/ }, ({ path }) => ({ path, namespace }));
  plugin.onResolve({ filter: /^\./, namespace }, ({ path }) => ({ path, external: true }));
  plugin.onLoad({ filter: /.*/, namespace }, ({ path }) => ({ contents: path === 'base:react'
    ? `export { reactRuntime } from ${JSON.stringify(BASE_MODULE)}` : `module.exports = require('base:react').reactRuntime[${JSON.stringify(path)}]` }));
} };
