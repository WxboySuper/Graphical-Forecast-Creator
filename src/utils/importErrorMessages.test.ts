/**
 * Import error messages test boundary: parser failures from JSON, ZIP packages,
 * and KMZ archives must reach users as short plain sentences, while the raw
 * parser error stays in the console for debugging.
 */
import { readForecastImportFile } from './fileUtils';
import { importKmlTransfer } from './forecastTransfer/kmlImportUtils';

const JSON_MESSAGE = 'This file is not valid JSON. It may be empty, cut off, or edited by hand.';
const KMZ_MESSAGE = 'This .kmz file is not a valid archive. Re-export it or try a different file.';

/** jsdom's File has no text() or arrayBuffer() here, so give the reader a browser-shaped file. */
const makeFile = (content: string, name: string, type: string): File => {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    type,
    size: bytes.byteLength,
    text: async () => content,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as unknown as File;
};

describe('import error messages', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  test('an empty JSON file gets a plain message and the raw parser error goes to the console', async () => {
    const file = makeFile('', 'empty.json', 'application/json');

    await expect(readForecastImportFile(file)).rejects.toThrow(JSON_MESSAGE);
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(SyntaxError));
  });

  test('a broken JSON file hides the parser position text from the user', async () => {
    const file = makeFile('{"forecastCycle": {', 'broken.json', 'application/json');

    const error = await readForecastImportFile(file).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(JSON_MESSAGE);
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(SyntaxError));
  });

  test('a corrupt KMZ archive gets a plain message and the raw JSZip error goes to the console', async () => {
    const file = new File(['not a zip at all'], 'broken.kmz', { type: 'application/vnd.google-earth.kmz' });

    await expect(importKmlTransfer(file, undefined, 'kmz')).rejects.toThrow(KMZ_MESSAGE);
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
  });
});
