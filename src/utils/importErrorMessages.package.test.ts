/** A package whose inner forecast copy is broken must not surface parser text. */
import JSZip from 'jszip';

jest.mock('../config/flags', () => ({ flag: () => true }));

import { readForecastImportFile } from './fileUtils';

describe('package fallback errors', () => {
  it('shows the plain package message for a broken forecast_cycle.json', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const zip = new JSZip();
    zip.file('workflow_package.json', '{"forecast":{}}');
    zip.file('forecast_cycle.json', '{broken');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const file = {
      name: 'package.zip',
      type: 'application/zip',
      size: bytes.byteLength,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as unknown as File;

    await expect(readForecastImportFile(file)).rejects.toThrow('File is not a valid GFC package.');
    consoleError.mockRestore();
  });
});
