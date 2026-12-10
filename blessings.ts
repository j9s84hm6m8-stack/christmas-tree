export const GIFT_COUNT = 18;
export const MESSAGE_LIMIT = 200;
export const FROM_LIMIT = 24;

export interface GiftBlessing {
  slot: number;
  title?: string;
  message: string;
  from: string;
  createdAt: string;
  locked?: boolean;
}

// 在此替换为你自己的初始祝福。访客只能阅读这份祝福。
export const INITIAL_BLESSING: GiftBlessing = {
  slot: 0,
  title: '给来到树下的你',
  message: '愿这个圣诞，灯火照着你回家的路，热茶暖着你的手。谢谢你来到这棵小树下，愿新的一年，有人和你分享寻常日子的欢喜，也有人陪你走过下雪的夜晚。',
  from: '种下这棵树的人',
  createdAt: '2026-12-25T00:00:00+08:00',
  locked: true,
};

export interface BlessingSnapshot {
  blessings: GiftBlessing[];
  storage: 'shared' | 'browser';
}

export function normalizeBlessings(entries: GiftBlessing[]): GiftBlessing[] {
  const slots = new Map<number, GiftBlessing>([[0, INITIAL_BLESSING]]);
  for (const entry of entries) {
    if (!entry || !Number.isInteger(entry.slot) || entry.slot < 1 || entry.slot >= GIFT_COUNT ||
        typeof entry.message !== 'string' || typeof entry.from !== 'string' ||
        typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) continue;
    slots.set(entry.slot, entry);
  }
  return [...slots.values()].sort((a, b) => a.slot - b.slot);
}

function validate(input: unknown) {
  const { slot, message, from } = (input ?? {}) as Record<string, unknown>;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot >= GIFT_COUNT) {
    throw new Error('请选择 1 至 17 号共享礼盒。');
  }
  const text = typeof message === 'string' ? message.trim() : '';
  const name = typeof from === 'string' ? from.trim() : '';
  if (!text || text.length > MESSAGE_LIMIT) throw new Error('请填写 1 至 200 字的祝福。');
  if (!name || name.length > FROM_LIMIT) throw new Error('请填写 1 至 24 字的署名。');
  return { slot, message: text, from: name };
}

export interface BlessingStore {
  read(): Promise<GiftBlessing[]>;
  claim(blessing: GiftBlessing): Promise<boolean>;
}

export async function runBlessingsApi(
  method: string | undefined,
  readBody: () => Promise<unknown>,
  store: BlessingStore,
  storage: BlessingSnapshot['storage'],
) {
  if (method !== 'GET' && method !== 'POST') {
    return { status: 405, body: { error: '仅支持 GET 和 POST。' } };
  }
  let blessing: GiftBlessing | undefined;
  if (method === 'POST') {
    try {
      blessing = { ...validate(await readBody()), createdAt: new Date().toISOString() };
    } catch (error) {
      return {
        status: 400,
        body: { error: error instanceof SyntaxError ? '祝福格式有误。' : (error as Error).message },
      };
    }
  }
  try {
    const claimed = blessing ? await store.claim(blessing) : true;
    const blessings = normalizeBlessings(await store.read());
    if (!claimed) {
      return { status: 409, body: { blessings, storage, error: '这个礼盒刚刚被封存了。' } };
    }
    return { status: blessing ? 201 : 200, body: { blessings, storage } };
  } catch (error) {
    console.error('Blessing storage error:', error);
    return { status: 503, body: { error: '祝福暂时无法同步，请稍后重试。' } };
  }
}

const LOCAL_KEY = 'christmas-tree:blessings:v1';

function readBrowserBlessings(remote: GiftBlessing[] = []): BlessingSnapshot {
  let local: GiftBlessing[] = [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]');
    if (Array.isArray(saved)) local = saved;
  } catch {
    // Privacy settings or an unreadable cache still allow visitors to open the initial gift.
  }
  return { blessings: normalizeBlessings([...remote, ...local]), storage: 'browser' };
}

async function request(init?: RequestInit) {
  const response = await fetch('/api/blessings', {
    ...init, cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('application/json'))) {
    return null;
  }
  const body = await response.json();
  if (!response.ok && response.status !== 409) {
    throw new Error(body.error || '祝福暂时无法同步，请稍后重试。');
  }
  return { snapshot: body as BlessingSnapshot, conflict: response.status === 409 };
}

export async function fetchSharedBlessings(): Promise<BlessingSnapshot> {
  const result = await request();
  if (!result) return readBrowserBlessings();
  const { snapshot } = result;
  return snapshot.storage === 'browser'
    ? readBrowserBlessings(snapshot.blessings)
    : { ...snapshot, blessings: normalizeBlessings(snapshot.blessings) };
}

export async function submitGiftBlessing(
  slot: number, message: string, from: string, storage: BlessingSnapshot['storage'] = 'shared',
): Promise<{ snapshot: BlessingSnapshot; conflict: boolean }> {
  const input = validate({ slot, message, from });
  if (storage === 'shared') {
    const result = await request({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!result || result.snapshot.storage !== 'shared') {
      throw new Error('共享存储暂时不可用，请关闭贺卡后重新打开再试。');
    }
    return result;
  }

  // Within a browser, serialize claims from two tabs when Web Locks are available.
  const save = () => {
    const { blessings } = readBrowserBlessings();
    if (blessings.some((entry) => entry.slot === slot)) {
      return { snapshot: { blessings, storage }, conflict: true };
    }
    const next = normalizeBlessings([...blessings, { ...input, createdAt: new Date().toISOString() }]);
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(next.filter((entry) => entry.slot !== 0)));
    } catch {
      throw new Error('浏览器无法保存祝福，请检查网站的存储权限。');
    }
    return { snapshot: { blessings: next, storage }, conflict: false };
  };
  return navigator.locks ? navigator.locks.request(LOCAL_KEY, save) : save();
}
