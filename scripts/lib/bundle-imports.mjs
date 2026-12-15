import { parse } from '@babel/parser';

/** Returns static module dependencies, excluding dynamic imports and preload metadata. */
export const getEagerModuleImports = (source) => {
  const ast = parse(source, { sourceType: 'module' });
  return ast.program.body
    .filter((node) => ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
    .flatMap((node) => node.source ? [node.source.value] : []);
};

/** Returns literal dynamic import targets, excluding imports with runtime expressions. */
export const getDynamicModuleImports = (source) => {
  const ast = parse(source, { sourceType: 'module' });
  const imports = [];
  collectDynamicImports(ast, imports);
  return [...new Set(imports)];
};

/** Collects literal dynamic imports from an AST in source order. */
const collectDynamicImports = (ast, imports) => {
  const pending = [ast];
  const metadataKeys = new Set(['loc', 'start', 'end', 'tokens', 'comments', 'extra']);
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    const sourceNode = node.type === 'ImportExpression'
      ? node.source
      : node.type === 'CallExpression' && node.callee.type === 'Import'
        ? node.arguments[0]
        : null;
    const specifier = literalImportValue(sourceNode);
    if (specifier !== null) imports.push(specifier);
    for (const [key, value] of Object.entries(node).reverse()) {
      if (metadataKeys.has(key)) continue;
      if (Array.isArray(value)) pending.push(...value.toReversed());
      else if (value && typeof value === 'object') pending.push(value);
    }
  }
};

/** Returns the string value for a static import argument, or null when dynamic. */
export const literalImportValue = (node) => {
  if (node?.type === 'StringLiteral' || node?.type === 'Literal') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked ?? null;
  return null;
};
