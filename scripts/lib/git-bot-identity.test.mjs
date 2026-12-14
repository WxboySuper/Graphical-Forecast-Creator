import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BOT_IDENTITY_ARGS } from './git-bot-identity.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('the bot authors its commit without saving an identity to the repository', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'bot-identity-'));
  /** Runs git inside the throwaway repository. */
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  try {
    git('init', '--quiet');
    git(...BOT_IDENTITY_ARGS, '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '-m', 'test');
    assert.equal(git('log', '-1', '--format=%an <%ae>|%cn'), 'github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>|github-actions[bot]');
    assert.doesNotMatch(readFileSync(path.join(repo, '.git/config'), 'utf8'), /\[user\]/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

for (const script of ['publish-opencode-changelog.mjs', 'publish-opencode-changelog-audit.mjs']) {
  test(`${script} never writes a git identity to config`, () => {
    const source = readFileSync(path.join(root, 'scripts', script), 'utf8');
    assert.doesNotMatch(source, /'config', 'user\./);
    assert.match(source, /\.\.\.BOT_IDENTITY_ARGS, 'commit'/);
  });
}
