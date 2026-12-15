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
  const literalValue = (node) => {
    if (node?.type === 'StringLiteral') return node.value;
    if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
    return null;
  };
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ImportExpression') {
      const specifier = literalValue(node.source);
      if (specifier !== null) imports.push(specifier);
    } else if (node.type === 'CallExpression' && node.callee.type === 'Import') {
      const specifier = literalValue(node.arguments[0]);
      if (specifier !== null) imports.push(specifier);
    }
    for (const [key, value] of Object.entries(node)) {
      if (['loc', 'start', 'end', 'tokens', 'comments', 'extra'].includes(key)) continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(ast);
  return [...new Set(imports)];
};
