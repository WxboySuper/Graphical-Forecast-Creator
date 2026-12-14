/**
 * Git options that author one commit as the Actions bot. Passed with `-c`, so nothing is saved
 * to the repository's config and later commits keep the developer's own identity.
 */
export const BOT_IDENTITY_ARGS = [
  '-c', 'user.name=github-actions[bot]',
  '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
];
