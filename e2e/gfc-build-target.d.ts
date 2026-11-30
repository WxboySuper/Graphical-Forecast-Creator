export {};

// tsconfig.e2e.json includes only e2e sources, so it does not load src/vite-env.d.ts.
declare global {
  const __GFC_BUILD_TARGET__: import('../src/config/buildTarget').BuildTarget;
}
