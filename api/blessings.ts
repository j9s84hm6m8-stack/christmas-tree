import type { IncomingMessage, ServerResponse } from 'node:http';
import { runBlessingsApi, type BlessingStore, type GiftBlessing } from '../blessings.ts';

const REDIS_KEY = 'digital-christmas-tree:blessings:v1';
const memory = new Map<number, GiftBlessing>();

const memoryStore: BlessingStore = {
  read: async () => [...memory.values()],
  claim: async (blessing) => {
    if (memory.has(blessing.slot)) return false;
    memory.set(blessing.slot, blessing);
    return true;
  },
};

function redisStore(url: string, token: string): BlessingStore {
  async function command<T>(...args: string[]): Promise<T> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) throw new Error(`Redis returned ${response.status}`);
    const data: { result: T; error?: string } = await response.json();
    if (data.error) throw new Error(data.error);
    return data.result;
  }
  return {
    read: async () => (await command<string[]>('HVALS', REDIS_KEY)).map((entry) => JSON.parse(entry)),
    claim: async (blessing) => (await command<number>(
      'HSETNX', REDIS_KEY, String(blessing.slot), JSON.stringify(blessing),
    )) === 1,
  };
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const upstash = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN;
  const url = upstash ? process.env.UPSTASH_REDIS_REST_URL : process.env.KV_REST_API_URL;
  const token = upstash ? process.env.UPSTASH_REDIS_REST_TOKEN : process.env.KV_REST_API_TOKEN;
  const store = url && token ? redisStore(url, token) : memoryStore;
  const result = await runBlessingsApi(req.method, async () => {
    const body = req.body;
    return typeof body === 'string' ? JSON.parse(body) : body;
  }, store, store === memoryStore ? 'browser' : 'shared');
  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (result.status === 405) res.setHeader('Allow', 'GET, POST');
  res.end(JSON.stringify(result.body));
}
