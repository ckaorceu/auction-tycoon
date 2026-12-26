import { useEffect, useRef } from 'react';
import { useGameStore } from '../store/gameStore';

/** 竞价日志：所有 AI 出价 / 放弃 / 抢拍 / 提前竞拍与玩家操作都会写入，并保留行为标签 */
export function BidLog() {
  const game = useGameStore((s) => s.game);
  const log = game?.log ?? [];
  const listRef = useRef<HTMLDivElement>(null);
  const openModal = useGameStore((s) => s.openModal);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log.length]);

  return (
    <section className="panel log-panel" aria-label="竞价日志">
      <header className="panel-head">
        <h3>
          竞价日志<span className="panel-sub">{log.length} 条</span>
        </h3>
        <button type="button" className="icon-btn log-expand-btn" onClick={() => openModal('logDetail')} title="查看完整竞价日志" aria-label="展开完整日志">
          ⤢
        </button>
      </header>
      <div className="log-list" ref={listRef} tabIndex={0} role="log" aria-live="polite">
        {log.map((entry) => (
          <div key={entry.id} className={`log-line log-${entry.kind}`}>
            <span className="log-round">{entry.round ? `R${entry.round}` : '·'}</span>
            <span className="log-text">{entry.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
