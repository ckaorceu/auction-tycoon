import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ModalShell } from './ModalShell';
import {
  CHECKIN_CYCLE_TOTAL,
  canCheckin,
  checkinDayCards,
  previewNextCheckin,
} from '../engine/checkin';
import { dateKey } from '../engine/rng';

export function CheckinModal() {
  const checkin = useGameStore((s) => s.checkin);
  const phase = useGameStore((s) => s.phase);
  const checkInNow = useGameStore((s) => s.checkInNow);
  const closeModal = useGameStore((s) => s.closeModal);

  const today = dateKey(new Date());
  const gate = canCheckin(checkin, today);
  const next = previewNextCheckin(checkin, today);
  const cards = checkinDayCards(checkin, today);
  const inMenu = phase === 'MENU';
  const canClaim = inMenu && gate.ok;
  const checkedToday = checkin.lastDate === today;

  let buttonLabel = `立即签到 · 领 ${fmtMoney(next.reward)}`;
  if (!inMenu) buttonLabel = '对局进行中 · 回大厅后可签到';
  else if (!gate.ok) buttonLabel = checkedToday ? '今日已签到 ✓' : '暂不可签到';

  return (
    <ModalShell title="每日签到" icon="calendar" onClose={closeModal} wide>
      <div className="checkin-summary">
        <div className="checkin-stat">
          <span>连续签到</span>
          <b>{checkin.streak} 天</b>
        </div>
        <div className="checkin-stat">
          <span>累计签到</span>
          <b>{checkin.totalDays} 次</b>
        </div>
        <div className="checkin-stat">
          <span>今日奖励</span>
          <b className="pos">{checkedToday ? '已领取' : fmtMoney(next.reward)}</b>
        </div>
        <div className="checkin-stat">
          <span>整轮共领</span>
          <b>{fmtMoney(CHECKIN_CYCLE_TOTAL)}</b>
        </div>
      </div>

      <div className="checkin-grid" aria-label="七日签到奖励">
        {cards.map((c) => (
          <div key={c.day} className={`checkin-day is-${c.status}${c.day === 7 ? ' is-big' : ''}`}>
            <span className="checkin-day-label">第 {c.day} 天</span>
            <span className="checkin-coin" aria-hidden="true">
              {c.status === 'claimed' ? '✓' : c.day === 7 ? '★' : '¥'}
            </span>
            <b className="checkin-reward">{fmtMoney(c.reward)}</b>
            <small className="checkin-status">
              {c.status === 'claimed' ? '已领取' : c.status === 'today' ? (c.day === 7 ? '今日大奖可领' : '今日可领') : c.day === 7 ? '连签大奖' : '未达成'}
            </small>
          </div>
        ))}
      </div>

      <div className="checkin-actions">
        <button type="button" className="btn btn-primary btn-lg" disabled={!canClaim} onClick={() => checkInNow()}>
          {buttonLabel}
        </button>
        {!canClaim && !checkedToday && inMenu && gate.reason ? (
          <p className="checkin-note is-warn">{gate.reason}</p>
        ) : null}
      </div>

      <ul className="checkin-rules">
        <li>奖励直接计入<strong>赛季累计硬币</strong>，可助力场次解锁与赛季排名，跨赛季不清零。</li>
        <li>按本地日期每天限领 1 次；连续签到第 7 天领取最高档奖励，中断后从第 1 天重新累计。</li>
        <li>为避免与当局结算账目冲突，对局进行中不可签到，请回到大厅领取。</li>
      </ul>
    </ModalShell>
  );
}
