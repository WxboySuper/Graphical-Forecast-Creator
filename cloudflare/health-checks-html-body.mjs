const declaredLengthExceedsLimit = (headers, maxBytes) => {
  const declaredLength = Number(headers.get('content-length'));
  return Number.isFinite(declaredLength) && declaredLength > maxBytes;
};

const readChunksWithinLimit = async (body, maxBytes, signal) => {
  const reader = body.getReader();
  const chunks = [];
  let byteLength = 0;
  const cancelReader = () => { void reader.cancel().catch(() => {}); };
  const cancelOnAbort = () => cancelReader();
  signal?.addEventListener('abort', cancelOnAbort, { once: true });
  try {
    if (signal?.aborted) {
      cancelReader();
      return null;
    }
    while (true) {
      const { done, value } = await reader.read();
      if (signal?.aborted) return null;
      if (done) return { chunks, byteLength };
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        cancelReader();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    cancelReader();
    return null;
  } finally {
    signal?.removeEventListener('abort', cancelOnAbort);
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
  if (signal?.aborted) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  if (declaredLengthExceedsLimit(response.headers, maxBytes)) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) return null;
  const content = await readChunksWithinLimit(response.body, maxBytes, signal);
  if (!content?.byteLength) return null;
  return decodeHtmlChunks(content.chunks, content.byteLength);
};
