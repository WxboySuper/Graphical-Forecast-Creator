import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const stableBranchPattern = /^refs\/heads\/stable\/[0-9]+(?:\.[0-9]+)?\.x$/;
const stableTagPattern = /^refs\/tags\/v[0-9]+(?:\.[0-9]+){0,2}$/;

/** Returns whether the workflow copy runs from a permitted production or beta ref. */
export function isAllowedWorkflowRef(target, ref) {
  if (target === 'beta') return ref === 'refs/heads/main';
  return target === 'production' && (stableBranchPattern.test(ref) || stableTagPattern.test(ref));
}

function main() {
  const workflowRef = process.env.GITHUB_REF;
  const target = process.env.DEPLOY_TARGET;
  assert.ok(workflowRef, 'GITHUB_REF is required');
  assert.ok(target === 'beta' || target === 'production', 'DEPLOY_TARGET must be beta or production');
  assert.ok(isAllowedWorkflowRef(target, workflowRef), `The ${target} workflow must run from an approved source ref`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
