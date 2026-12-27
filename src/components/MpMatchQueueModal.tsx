import { useEffect, useState } from 'react';
import { VENUES } from '../engine/constants';
import { ModalShell } from './ModalShell';
import { mpController, useMpUiStore } from '../online/mpController';

export function MpMatchQueueModal() {
  const queue = useMpUiStore((s) => s.queueInfo);
  const [, forceTick] = useState(0);
  const startedAt = queue?.startedAt ?? Date.now();

  useEffect(() => {
    if (!queue?.active) return;
    const iv = setInterval(() => forceTick((n) => n + 1), 100);
    return () => clearInterval(iv);
  }, [queue?.active]);

  if (!queue || !queue.active) return null;

  const elapsedMs = Date.now() - startedAt;
  const secText = (elapsedMs / 1000).toFixed(1);
  const pct = Math.min(100, Math.round((elapsedMs / 8000) * 100));

  return (
    <ModalShell title="正在匹配对手…" icon="radar" onClose={() => void mpController.cancelQuickMatch()}>
      <div className="mp-queue-box">
        <div className="mp-radar" aria-hidden="true">
          <span className="mp-radar-core">{VENUES[queue.venue].name.slice(0, 1)}</span>
        </div>
        <b className="mp-queue-title">正在寻找 {VENUES[queue.venue].name} 对手</b>
        <div className="mp-queue-nums">已等待 {secText} 秒 · 当前队列约 {queue.queueSize} 人</div>
        <div className="mp-queue-track" aria-label="匹配等待进度">
          <div className="mp-queue-fill" style={{ width: `${pct}%` }} />
        </div>
        <p className="mp-queue-rule">满 4 人秒开 · 满 2 人等满 3 秒成团 · 满 8 秒未凑满自动 AI 补位开局</p>
        <button type="button" className="ic-pill-btn mp-cancel-queue" onClick={() => void mpController.cancelQuickMatch()}>
          取消匹配
        </button>
      </div>
    </ModalShell>
  );
}
