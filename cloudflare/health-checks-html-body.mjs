const declaredLengthExceedsLimit = (headers, maxBytes) => {
  const declaredLength = Number(headers.get('content-length'));
  return Number.isFinite(declaredLength) && declaredLength > maxBytes;
};

const cancelReader = (reader) => { void reader.cancel().catch(() => {}); };
const cancelBody = (body) => { void body?.cancel().catch(() => {}); };
const cancelBodyAndWait = async (body) => { try { await body?.cancel(); } catch { /* Best-effort cleanup. */ } };
const canReadBody = (response, maxBytes, signal) => !signal.aborted
  && !declaredLengthExceedsLimit(response.headers, maxBytes)
  && Boolean(response.body);

const readChunksWithinLimit = async (body, maxBytes, signal) => {
  const reader = body.getReader();
  const chunks = [];
  let byteLength = 0;
  const cancelOnAbort = () => cancelReader(reader);
  signal.addEventListener('abort', cancelOnAbort, { once: true });
  try {
    if (signal.aborted) {
      cancelReader(reader);
      return null;
    }
    while (true) {
      const { done, value } = await reader.read();
      if (signal.aborted) return null;
      if (done) return { chunks, byteLength };
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        try { await reader.cancel(); } catch { /* Best-effort cleanup. */ }
        return null;
      }
      chunks.push(value);
    }
  } catch {
    cancelReader(reader);
    return null;
  } finally {
    signal.removeEventListener('abort', cancelOnAbort);
    reader.releaseLock();
  }
};

const decodeHtmlChunks = (chunks, byteLength) => {
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
};

/** Reads and decodes a response body only while its byte size stays under the limit. */
export const readHtmlBodyWithinLimit = async (response, maxBytes, signal) => {
  const deadline = signal ?? new AbortController().signal;
  if (!canReadBody(response, maxBytes, deadline)) {
    if (deadline.aborted) cancelBody(response.body);
    else await cancelBodyAndWait(response.body);
    return null;
  }
  const content = await readChunksWithinLimit(response.body, maxBytes, deadline);
  if (!content?.byteLength) return null;
  return decodeHtmlChunks(content.chunks, content.byteLength);
};
