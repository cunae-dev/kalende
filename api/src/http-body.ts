export class ResponseTooLarge extends Error {}

export async function readBoundedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const { body } = response;
  if (!body) return Buffer.alloc(0);
  if (Number(response.headers.get('content-length') ?? '0') > maxBytes) {
    await body.cancel();
    throw new ResponseTooLarge();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ResponseTooLarge();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}
