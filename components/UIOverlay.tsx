import { GIFT_COUNT } from '../blessings';
import { TreeMode } from '../types';

interface UIOverlayProps {
  mode: TreeMode;
  count: number;
  notice: string;
  finding: boolean;
  onWrite: () => void;
}

export function UIOverlay({ mode, count, notice, finding, onWrite }: UIOverlayProps) {
  return (
    <div className="overlay">
      <header className="tree-heading">
        <h1>Merry Christmas</h1>
      </header>
      <footer className="tree-toolbar">
        <p className="tree-hint">
          {mode === TreeMode.FORMED
            ? '轻点圣诞树 · 展开礼物星海'
            : '点击礼盒拆开或写下祝福 · 轻点空白合拢'}
        </p>
        <div className="tree-actions">
          <span className="blessing-count" aria-live="polite">已封存 {count} / {GIFT_COUNT} 份祝福</span>
          <button type="button" className="write-shortcut" onClick={onWrite} disabled={finding}>
            {finding ? '寻找礼盒中…' : count === GIFT_COUNT ? '祝福已集齐' : '写一份祝福'}
          </button>
        </div>
        <p className="tree-notice" role="status">{notice}</p>
      </footer>
    </div>
  );
}
