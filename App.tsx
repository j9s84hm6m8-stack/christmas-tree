import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { Experience } from './components/Experience';
import { UIOverlay } from './components/UIOverlay';
import {
  fetchSharedBlessings, submitGiftBlessing, FROM_LIMIT, GIFT_COUNT, INITIAL_BLESSING, MESSAGE_LIMIT,
  type BlessingSnapshot,
} from './blessings';
import { TreeMode } from './types';

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <p className="scene-error">圣诞树加载失败。你仍然可以写下祝福。</p>;
    return this.props.children;
  }
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long' });

export default function App() {
  const [mode, setMode] = useState(TreeMode.FORMED);
  const [snapshot, setSnapshot] = useState<BlessingSnapshot | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [from, setFrom] = useState('');
  const [finding, setFinding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncIssue, setSyncIssue] = useState(false);
  const [notice, setNotice] = useState('');
  const [cardError, setCardError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const latest = useRef<BlessingSnapshot | null>(null);
  const requestVersion = useRef(0);
  const saveInFlight = useRef(false);
  const findingInFlight = useRef(false);
  const entries = useMemo(() => snapshot?.blessings ?? [INITIAL_BLESSING], [snapshot]);
  const filledSlots = useMemo(() => new Set(entries.map((entry) => entry.slot)), [entries]);
  const blessing = entries.find((entry) => entry.slot === slot);
  const cardOpen = slot !== null;

  const apply = useCallback((next: BlessingSnapshot) => {
    latest.current = next;
    setSnapshot(next);
    setSyncIssue(false);
  }, []);

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const next = await fetchSharedBlessings();
      if (version === requestVersion.current) apply(next);
    } catch {
      if (version === requestVersion.current) setSyncIssue(true);
    }
    return latest.current;
  }, [apply]);

  useEffect(() => {
    void refresh();
    return () => { requestVersion.current++; };
  }, [refresh]);

  useEffect(() => {
    if (mode !== TreeMode.CHAOS) return;
    const update = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(update, 15000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('storage', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('storage', update);
    };
  }, [mode, refresh]);

  useEffect(() => {
    if (!cardOpen || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [cardOpen]);

  function clearDraft() {
    setMessage('');
    setFrom('');
    setCardError('');
  }

  function openGift(next: number) {
    setNotice('');
    clearDraft();
    setSlot(next);
  }

  function selectGift(next: number) {
    openGift(next);
    if (!filledSlots.has(next)) void refresh();
  }

  function closeGift() {
    if (saveInFlight.current) return;
    setSlot(null);
    clearDraft();
  }

  function toggleTree() {
    if (cardOpen) return;
    setNotice('');
    if (mode === TreeMode.FORMED) {
      setMode(TreeMode.CHAOS);
      void refresh();
    } else {
      setMode(TreeMode.FORMED);
    }
  }

  function firstEmpty(entries: BlessingSnapshot['blessings']) {
    const taken = new Set(entries.map((entry) => entry.slot));
    for (let index = 1; index < GIFT_COUNT; index++) {
      if (!taken.has(index)) return index;
    }
    return null;
  }

  async function findGift() {
    if (cardOpen || findingInFlight.current) return;
    findingInFlight.current = true;
    setFinding(true);
    setNotice('');
    if (mode === TreeMode.FORMED) setMode(TreeMode.CHAOS);
    try {
      const next = await refresh();
      const empty = firstEmpty(next?.blessings ?? entries);
      if (empty === null) setNotice('18 份圣诞祝福已经集齐，可以继续拆开阅读。');
      else openGift(empty);
    } finally {
      findingInFlight.current = false;
      setFinding(false);
    }
  }

  function openNext() {
    if (slot === null) return;
    const next = entries.find((entry) => entry.slot > slot)
      ?? entries.find((entry) => entry.slot !== slot);
    const nextSlot = next?.slot ?? firstEmpty(entries);
    if (nextSlot !== null) openGift(nextSlot);
  }

  async function saveGift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (slot === null || blessing || saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setCardError('');
    try {
      const current = latest.current ?? await refresh();
      if (!current) throw new Error('暂时无法连接祝福树，请重试。');
      const result = await submitGiftBlessing(slot, message, from, current.storage);
      requestVersion.current++;
      apply(result.snapshot);
      if (result.conflict) {
        setCardError('有人先封存了这份礼盒，你可以把原来的留言放进另一个空礼盒。');
      } else {
        clearDraft();
      }
    } catch (error) {
      setCardError(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')
        ? '暂时无法连接祝福树，请重试。'
        : error instanceof Error ? error.message : '封存失败，请重试。');
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  const status = notice || (syncIssue ? '祝福暂时无法同步' :
    snapshot?.storage === 'browser' ? '祝福保存在此浏览器 · 此站点尚未配置共享存储' : '');
  const otherEmpty = firstEmpty(entries);
  const draftDisplaced = !!blessing && !saving && !!(message || from);

  return (
    <main className="tree-app">
      <SceneBoundary>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 3.2, 25.5], fov: 45 }}
          gl={{ antialias: false, stencil: false, alpha: false }}
          shadows
        >
          <Suspense fallback={null}>
            <Experience mode={mode} filledSlots={filledSlots} cardOpen={cardOpen}
              onToggle={toggleTree} onGiftSelect={selectGift} />
          </Suspense>
        </Canvas>
      </SceneBoundary>

      <UIOverlay mode={mode} count={entries.length} notice={status} finding={finding} onWrite={findGift} />

      {slot !== null && (
        <dialog ref={dialog} className="gift-dialog" aria-labelledby="gift-title"
          onCancel={(event) => { event.preventDefault(); closeGift(); }}>
          <article className="gift-card">
            <header className="card-heading">
              <p className="gift-number">{slot === 0 ? '00 号 · 金色主礼盒' : `${String(slot).padStart(2, '0')} 号礼盒`}</p>
              <h2 id="gift-title" tabIndex={-1} autoFocus>
                {blessing ? blessing.title || '收到一份圣诞祝福' : '写下你的圣诞祝福'}
              </h2>
            </header>

            {blessing ? (
              <>
                <p className="blessing-message">{blessing.message}</p>
                <footer className="blessing-signature">
                  <strong>{blessing.from}</strong>
                  <time dateTime={blessing.createdAt}>{dateFormat.format(new Date(blessing.createdAt))}</time>
                </footer>
                {draftDisplaced && (
                  <p className="card-status" role="status">{otherEmpty === null ? '礼盒已经集齐。' :
                    cardError || '这份礼盒刚被封存，你可以把留言放进另一个空礼盒。'}</p>
                )}
                <div className="card-actions">
                  <button type="button" onClick={closeGift}>关闭</button>
                  {draftDisplaced && otherEmpty !== null ? (
                    <button className="primary" type="button"
                      onClick={() => { setCardError(''); setSlot(otherEmpty); }}>换个空礼盒</button>
                  ) : (
                    <button className="primary" type="button" onClick={openNext}>拆下一个礼盒</button>
                  )}
                </div>
              </>
            ) : (
              <form className="blessing-form" onSubmit={saveGift}>
                <label htmlFor="blessing-message">祝福正文</label>
                <textarea id="blessing-message" rows={4} maxLength={MESSAGE_LIMIT} required
                  placeholder="愿这个圣诞……" value={message} disabled={saving}
                  onChange={(event) => setMessage(event.target.value)} />
                <span className="message-count">{message.length} / {MESSAGE_LIMIT}</span>
                <label htmlFor="blessing-from">署名</label>
                <input id="blessing-from" type="text" autoComplete="nickname" maxLength={FROM_LIMIT} required
                  placeholder="留下你的名字" value={from} disabled={saving}
                  onChange={(event) => setFrom(event.target.value)} />
                {snapshot?.storage === 'browser' && <p className="card-status">这份祝福将保存在此浏览器。</p>}
                {cardError && <p className="card-error" role="alert">{cardError}</p>}
                <div className="card-actions">
                  <button type="button" onClick={closeGift} disabled={saving}>关闭</button>
                  <button className="primary" type="submit" disabled={saving}>
                    {saving ? '封存中…' : '封存进礼盒'}
                  </button>
                </div>
              </form>
            )}
          </article>
        </dialog>
      )}
    </main>
  );
}
