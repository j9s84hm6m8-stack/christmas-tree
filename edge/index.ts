import { normalizeBlessings, runBlessingsApi, type BlessingStore, type GiftBlessing } from '../blessings';

declare class EdgeKV {
  constructor(options: { namespace: string });
  get(key: string, options: { type: 'text' }): Promise<string | undefined>;
  put(key: string, value: string): Promise<void>;
}

const NAMESPACE = 'christmas_blessings';
const BLESSINGS_KEY = 'shared_blessings_v1';
const MAX_BODY_BYTES = 8192;

function createBlessingStore(): BlessingStore {
  let kv: EdgeKV;
  let written: GiftBlessing[] | undefined;

  async function read(): Promise<GiftBlessing[]> {
    // The edge replica can still be stale immediately after a successful write.
    if (written) return written;
    if (typeof EdgeKV !== 'function') throw new Error('ESA EdgeKV is unavailable.');
    kv ??= new EdgeKV({ namespace: NAMESPACE });
    const text = await kv.get(BLESSINGS_KEY, { type: 'text' });
    if (text == null) return [];
    const entries: unknown = JSON.parse(text);
    if (!Array.isArray(entries)) throw new Error('Invalid shared blessings in ESA EdgeKV.');
    return normalizeBlessings(entries);
  }

  return {
    read,
    async claim(blessing) {
      const entries = await read();
      if (entries.some(({ slot }) => slot === blessing.slot)) return false;

      const next = normalizeBlessings([...entries, blessing]);
      await kv.put(BLESSINGS_KEY, JSON.stringify(next));
      written = next;
      return true;
    },
  };
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.body) throw new SyntaxError();

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        throw new Error('祝福请求体不能超过 8192 字节。');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(
    request: Request,
    env?: { Assets?: { fetch(req: Request): Promise<Response> } },
  ): Promise<Response> {
    if (new URL(request.url).pathname !== '/api/blessings') {
      if (env?.Assets?.fetch) return env.Assets.fetch(request);
      return fetch(request);
    }

    const { status, body } = await runBlessingsApi(
      request.method,
      () => readBody(request),
      createBlessingStore(),
      'shared',
    );
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    if (status === 405) headers.set('Allow', 'GET, POST');
    if (status === 503 && request.method === 'GET') {
      return new Response(JSON.stringify({ blessings: normalizeBlessings([]), storage: 'browser' }), {
        status: 200,
        headers,
      });
    }
    return new Response(JSON.stringify(body), { status, headers });
  },
};
