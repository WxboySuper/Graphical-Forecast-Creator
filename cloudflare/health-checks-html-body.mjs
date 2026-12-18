const declaredLengthExceedsLimit = (headers, maxBytes) => {
  const declaredLength = Number(headers.get('content-length'));
  return Number.isFinite(declaredLength) && declaredLength > maxBytes;
};

const readChunksWithinLimit = async (body, maxBytes) => {
  const reader = body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return { chunks, byteLength };
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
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
export const readHtmlBodyWithinLimit = async (response, maxBytes) => {
  if (declaredLengthExceedsLimit(response.headers, maxBytes)) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) return null;
  const content = await readChunksWithinLimit(response.body, maxBytes);
  if (!content?.byteLength) return null;
  return decodeHtmlChunks(content.chunks, content.byteLength);
};
