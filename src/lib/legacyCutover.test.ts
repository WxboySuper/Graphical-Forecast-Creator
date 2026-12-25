type CutoverModule = typeof import('./legacyCutover');

const reply = (status: number, body: unknown) => ({ status, json: async () => body });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });

describe('legacy cutover prompt', () => {
  let cutover: CutoverModule;
  let confirm: jest.SpyInstance;
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.resetModules();
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    cutover = jest.requireActual<CutoverModule>('./legacyCutover');
  });

  afterEach(() => confirm.mockRestore());

  test('recognizes only the explicit write_freeze response', () => {
    expect(cutover.isWriteFreeze(503, { code: 'write_freeze' })).toBe(true);
    expect(cutover.isWriteFreeze(503, { code: 'unavailable' })).toBe(false);
    expect(cutover.isWriteFreeze(500, { code: 'write_freeze' })).toBe(false);
    expect(cutover.isWriteFreeze(503, null)).toBe(false);
  });

  test('prompts once for repeated frozen API responses', () => {
    cutover.noteRejectedApiResponse(503, { code: 'write_freeze' });
    cutover.noteRejectedApiResponse(503, { code: 'write_freeze' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('ignores ordinary server errors', async () => {
    cutover.noteRejectedApiResponse(503, { error: 'Cloud storage is unavailable.' });
    cutover.noteRejectedApiResponse(500, {});
    await flush();
    expect(confirm).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('prompts when a denied Firestore write happens during the freeze', async () => {
    fetchMock.mockResolvedValue(reply(503, { code: 'write_freeze' }));
    await expect(cutover.guardCloudWrite(Promise.reject(denied))).rejects.toBe(denied);
    await flush();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  test.each([['3.0.0', 1], ['2.6.0', 0]])('after a 401, a published %s build prompts %i time(s)', async (version, times) => {
    fetchMock.mockImplementation(async (url: string) => (url === '/version.json' ? reply(200, { version }) : reply(401, {})));
    cutover.noteRejectedApiResponse(401, {});
    await flush();
    expect(confirm).toHaveBeenCalledTimes(times);
  });

  test('still reads version.json when the probe fails', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/version.json') return reply(200, { version: '3.0.0' });
      throw new TypeError('probe failed');
    });
    cutover.noteRejectedApiResponse(401, {});
    await flush();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  test('does not probe again right after a negative check', async () => {
    fetchMock.mockResolvedValue(reply(200, { version: '2.6.0' }));
    cutover.noteRejectedApiResponse(401, {});
    await flush();
    cutover.noteRejectedApiResponse(401, {});
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('does not prompt for a normal rules refusal or an offline probe', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(cutover.guardCloudWrite(Promise.reject(denied))).rejects.toBe(denied);
    await flush();
    expect(confirm).not.toHaveBeenCalled();
  });
});
