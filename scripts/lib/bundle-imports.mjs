import { parse } from '@babel/parser';

const PARSER_PLUGINS = ['importMeta', 'topLevelAwait', 'dynamicImport'];

/** Parses bundled ECMAScript syntax supported in Vite output. */
const parseModule = (source) => parse(source, { sourceType: 'module', plugins: PARSER_PLUGINS });

/** Returns static module dependencies, excluding dynamic imports and preload metadata. */
export const getEagerModuleImports = (source) => {
  const ast = parseModule(source);
  return ast.program.body
    .filter((node) => ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
    .flatMap((node) => node.source ? [node.source.value] : []);
};

/** Returns a string literal value, or null for non-string ESTree nodes. */
const readStringLiteral = (node) => typeof node.value === 'string' ? node.value : null;

/** Returns a template value only when it contains no runtime expressions. */
const readStaticTemplate = (node) => {
  if (node.expressions?.length !== 0) return null;
  const value = node.quasis?.[0]?.value?.cooked;
  return typeof value === 'string' ? value : null;
};

const STATIC_IMPORT_READERS = Object.freeze({
  StringLiteral: readStringLiteral,
  Literal: readStringLiteral,
  TemplateLiteral: readStaticTemplate,
});

/** Returns the string value for a static import argument, or null when dynamic. */
export const literalImportValue = (node) => STATIC_IMPORT_READERS[node?.type]?.(node) ?? null;

/** Returns the source node for either standard dynamic-import AST form. */
const dynamicImportSource = (node) => {
  if (node.type === 'ImportExpression') return node.source;
  if (node.type === 'CallExpression' && node.callee.type === 'Import') return node.arguments[0];
  return null;
};

/** Returns literal dynamic import targets, excluding imports with runtime expressions. */
/** Processes one AST object and appends its children for iterative traversal. */
const visitAstNode = (node, pending, imports, metadataKeys) => {
  if (!node || typeof node !== 'object') return;
  const specifier = literalImportValue(dynamicImportSource(node));
  if (specifier !== null) imports.push(specifier);
  const children = Object.entries(node).reverse()
    .filter(([key]) => !metadataKeys.has(key))
    .flatMap(([, value]) => Array.isArray(value) ? value.toReversed() : [value])
    .filter((value) => value && typeof value === 'object');
  pending.push(...children);
};

/** Collects literal dynamic imports from an AST in source order. */
const collectDynamicImports = (ast, imports) => {
  const pending = [ast];
  const metadataKeys = new Set(['loc', 'start', 'end', 'tokens', 'comments', 'extra']);
  while (pending.length > 0) visitAstNode(pending.pop(), pending, imports, metadataKeys);
};

/** Returns literal dynamic import targets, excluding imports with runtime expressions. */
export const getDynamicModuleImports = (source) => {
  const imports = [];
  collectDynamicImports(parseModule(source), imports);
  return [...new Set(imports)];
};
