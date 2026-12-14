/**
 * Covers release input validation, previous-tag selection, changelog lanes, and release-body assembly.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCuratedNotes,
  buildReleaseNotes,
  buildGitHubReleaseCreateArgs,
  buildGitHubReleaseUploadArgs,
  publishGitHubRelease,
  fallbackPrNotes,
  resolvePreviousTag,
  validateReleaseInputs,
} from './create-github-release.mjs';

const releases = [
  { tagName: 'v1.6.6', isPrerelease: false },
  { tagName: 'v1.7.0-beta.8', isPrerelease: true },
  { tagName: 'v1.7.0-beta.9', isPrerelease: true },
];

test('validates release version and target ref inputs', () => {
  assert.doesNotThrow(() => validateReleaseInputs({ version: '1.7.0-beta.1', targetRef: 'main' }));
  assert.doesNotThrow(() => validateReleaseInputs({ version: '1.7.0-beta.1', targetRef: 'a'.repeat(40) }));
  assert.throws(() => validateReleaseInputs({ version: 'latest', targetRef: 'main' }), /Usage:/);
  assert.throws(() => validateReleaseInputs({ version: '1.7.0', targetRef: 'bad ref' }), /Invalid target ref/);
});

test('skips release lookup for curated-only notes', () => {
  assert.equal(resolvePreviousTag({
    mode: 'changelog',
    version: '1.7.0',
    repository: 'example/repo',
    releases,
  }), null);
});

test('honors an explicit previous release tag', () => {
  assert.equal(resolvePreviousTag({
    mode: 'prs',
    explicitPreviousTag: 'v1.6.6',
    version: '1.7.0',
    repository: 'example/repo',
    releases,
  }), 'v1.6.6');
});

test('builds curated notes through the selected changelog lane', () => {
  const notes = buildCuratedNotes({
    changelog: '## [Unreleased]\n\n- Beta improvement.',
    version: '1.7.0-beta.1',
    lane: 'next-major',
  });
  assert.match(notes, /Beta improvement/);
});

test('composes the final release body from curated and generated notes', () => {
  const notes = buildReleaseNotes({
    mode: 'changelog-and-prs',
    curatedNotes: '## v1.6.7\n\n- Stable fix.',
    generatedNotes: '## What\'s Changed\n\n- #123 Fix',
    changelogUrl: 'https://github.com/example/repo/blob/main/CHANGELOG.md',
  });
  assert.match(notes, /Stable fix/);
  assert.match(notes, /#123 Fix/);
});

test('beta notes are the pull requests since the previous beta, not the whole curated changelog', () => {
  const fullChangelog = '## v1.8.0-beta.10\n\n- Every change from every earlier v1.8 beta.';
  const notes = buildReleaseNotes({
    mode: 'prs',
    curatedNotes: fullChangelog,
    generatedNotes: "## What's Changed\n\n- feat: only this beta (#123)",
    changelogUrl: 'https://github.com/example/repo/blob/main/CHANGELOG.md',
  });
  assert.match(notes, /only this beta/);
  assert.doesNotMatch(notes, /Every change from every earlier/);
  assert.match(notes, /Full curated changelog:/);
});

test('falls back to a comparison link, never the full changelog, when PR notes cannot be generated', () => {
  const notes = fallbackPrNotes({ repository: 'example/repo', tag: 'v1.8.0-beta.5', previousTag: 'v1.8.0-beta.4' });
  assert.match(notes, /compare\/v1\.8\.0-beta\.4\.\.\.v1\.8\.0-beta\.5/);
  assert.equal(fallbackPrNotes({ repository: 'example/repo', tag: 'v1.8.0-beta.1', previousTag: null }), '## v1.8.0-beta.1\n\nRelease notes could not be generated.');
});

test('publishes the generated Markdown notes with every GitHub release', () => {
  const args = buildGitHubReleaseCreateArgs({
    tag: 'v1.7.0-beta.2',
    targetRef: 'main',
    notesFile: 'beta-release-notes.md',
    prerelease: true,
    draft: true,
    verifyTag: true,
  });
  assert.ok(args.includes('beta-release-notes.md#GFC-v1.7.0-beta.2-release-notes.md'));
  assert.ok(args.includes('--notes-file'));
  assert.ok(args.includes('--prerelease'));
  assert.ok(args.includes('--draft'));
  assert.ok(args.includes('--verify-tag'));
  assert.deepEqual(buildGitHubReleaseUploadArgs({ tag: 'v1.6.7', notesFile: 'stable-release-notes.md' }), [
    'release', 'upload', 'v1.6.7', 'stable-release-notes.md#GFC-v1.6.7-release-notes.md',
  ]);
});

test('stable GitHub release title and tag use the short flat label', () => {
  const args = buildGitHubReleaseCreateArgs({
    tag: 'v2.4', targetRef: 'stable/2.x', notesFile: 'stable-release-notes.md', prerelease: false,
  });
  assert.equal(args[2], 'v2.4');
  assert.equal(args[args.indexOf('--title') + 1], 'v2.4');
  assert.ok(args.includes('stable-release-notes.md#GFC-v2.4-release-notes.md'));
});

test('dry run writes notes without publishing', () => {
  const changelog = '## [Unreleased]\n\n### Next major / beta\n\n#### Added\n- Beta item.\n';
  const notes = buildReleaseNotes({
    mode: 'changelog',
    curatedNotes: buildCuratedNotes({ changelog, version: '1.8.0-beta.1', lane: 'next-major' }),
    generatedNotes: '',
    changelogUrl: 'https://github.com/example/repo/blob/main/CHANGELOG.md',
  });
  assert.match(notes, /Beta item/);
});

test('adds the portable notes asset to an existing release', () => {
  const commands = [];
  // skipcq: JS-D1001 — test double records gh invocations inline
  const runCommand = (args) => {
    commands.push(args);
    if (args.length === 3 && args[1] === 'view') return '';
    if (args.includes('--json')) return JSON.stringify({ assets: [] });
    return '';
  };
  const result = publishGitHubRelease({
    tag: 'v1.6.7', targetRef: 'stable/1.6.x', notesFile: 'stable-release-notes.md', prerelease: false, runCommand,
  });
  assert.equal(result, 'GitHub release v1.6.7 already exists.');
  assert.deepEqual(commands.at(-1), buildGitHubReleaseUploadArgs({ tag: 'v1.6.7', notesFile: 'stable-release-notes.md' }));
});

test('creates a release and attaches the same generated notes used for its public description', () => {
  const commands = [];
  const result = publishGitHubRelease({
    tag: 'v1.7.0-beta.2', targetRef: 'main', notesFile: 'beta-release-notes.md', prerelease: true,
    runCommand: (args) => {
      commands.push(args);
      if (args.length === 3 && args[1] === 'view') throw new Error('release not found');
      return '';
    },
  });
  assert.equal(result, 'Created GitHub release v1.7.0-beta.2 (prerelease).');
  assert.deepEqual(commands.at(-1), buildGitHubReleaseCreateArgs({
    tag: 'v1.7.0-beta.2', targetRef: 'main', notesFile: 'beta-release-notes.md', prerelease: true,
  }));
});
