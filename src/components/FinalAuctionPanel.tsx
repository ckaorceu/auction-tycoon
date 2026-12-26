import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import {
  actorIdOf,
  bidsLeftFor,
  canPlayerAct,
  contenderIds,
  hasPassedOut,
  incrementFor,
  nextMinBid,
  validateFinalBid,
} from '../engine/auction';
import { HUMAN_ID, HUMAN_TURN_MS } from '../engine/constants';
import { playSound } from '../audio/sound';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtClock, fmtCompact, fmtMoney, parseBidInput } from '../utils/format';
import { Kbd } from './Kbd';
import { CoinIcon } from './IndustrialBits';

/** 最终拍卖：英式公开加价，5 次出价机会，20 秒回合倒计时，支持空格 / Enter / P */
export function FinalAuctionPanel() {
  const game = useGameStore((s) => s.game);
  const humanFinalBid = useGameStore((s) => s.humanFinalBid);
  const humanFinalPass = useGameStore((s) => s.humanFinalPass);
  const humanExitAuction = useGameStore((s) => s.humanExitAuction);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const compact = useCompactLandscape();
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineClockOffset = useGameStore((s) => s.onlineClockOffset);

  const faLive = game?.finalAuction ?? null;
  const myId = game?.selfId ?? HUMAN_ID;
  const human = game?.players.find((p) => p.id === myId);
  const actor = faLive && !faLive.finished ? actorIdOf(faLive) : null;
  const myTurn = Boolean(faLive && !faLive.finished && actor === myId && human && canPlayerAct(faLive, actor, human.coins).can);
  const min = faLive ? nextMinBid(faLive) : 0;

  const [amountStr, setAmountStr] = useState<string>(() => String(min));
  const [now, setNow] = useState<number>(() => Date.now());
  const [confirmExit, setConfirmExit] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const turnKey = faLive
    ? `${faLive.turnIndex}:${faLive.totalBids}:${faLive.consecutivePasses}:${faLive.finished}:${(faLive.passedOut ?? []).length}`
    : 'none';

  useEffect(() => {
    setConfirmExit(false);
    if (faLive && !faLive.finished && myTurn) {
      setAmountStr(String(nextMinBid(faLive)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey, myTurn]);

  useEffect(() => {
    if (!confirmExit) return;
    const t = setTimeout(() => setConfirmExit(false), 3500);
    return () => clearTimeout(t);
  }, [confirmExit]);

  useEffect(() => {
    if (!myTurn) return;
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(iv);
  }, [myTurn, turnKey]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'p' && e.key !== 'P') return;
      const st = useGameStore.getState();
      if (st.phase !== 'FINAL_AUCTION' || st.modal !== null) return;
      const g = st.game;
      const f = g?.finalAuction;
      const h = g?.players.find((p) => p.id === (g.selfId ?? HUMAN_ID));
      if (!g || !f || !h || f.finished) return;
      const selfId = g.selfId ?? HUMAN_ID;
      if (actorIdOf(f) !== selfId) return;

      const target = e.target as HTMLElement | null;
      const isButton = Boolean(target && (target.tagName === 'BUTTON' || target.closest('button') !== null));
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'));

      if (e.key === ' ') {
        if (isButton) return;
        e.preventDefault();
        setAmountStr(String(nextMinBid(f)));
        playSound('click');
        return;
      }
      if (e.key === 'Enter') {
        if (isButton) return;
        e.preventDefault();
        const raw = amountStr.trim();
        const amount = raw === '' ? nextMinBid(f) : parseBidInput(raw);
        if (amount === null) {
          st.toast('金额格式不正确：请输入如 2300000 或 230万', 'danger');
          playSound('lose');
          return;
        }
        const check = validateFinalBid(f, selfId, amount, h.coins);
        if (check.ok) {
          st.humanFinalBid(amount);
        } else {
          st.toast(check.reason, 'danger');
          playSound('lose');
        }
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        if (typing) return;
        e.preventDefault();
        st.humanFinalPass();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [amountStr]);

  if (!game || !faLive || !human) return null;
  const fa = faLive;

  const leader = fa.highBidderId ? game.players.find((p) => p.id === fa.highBidderId) : undefined;
  const coinsByPlayer = Object.fromEntries(game.players.map((p) => [p.id, p.coins]));
  const activeCompetitors = contenderIds(fa, coinsByPlayer).length;
  const passedOutCount = (fa.passedOut ?? []).length;
  const iPassedOut = hasPassedOut(fa, myId);
  const iAmLeader = fa.highBidderId === myId;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;

  const deadline = game.turnDeadline;
  const remainMs = deadline !== null ? Math.max(0, deadline - (onlineActive ? now + onlineClockOffset : now)) : HUMAN_TURN_MS;
  const remainPct = Math.max(0, Math.min(100, (remainMs / HUMAN_TURN_MS) * 100));

  const parsed = parseBidInput(amountStr);
  const check: { ok: true } | { ok: false; reason: string } =
    parsed === null
      ? { ok: false, reason: '金额格式不正确（例：230万）' }
      : validateFinalBid(fa, myId, parsed, human.coins);
  const waitingPlayer = game.players.find((p) => p.id === actor);

  return (
    <section className="panel phase-panel final-panel ic-phase" aria-label="最终拍卖">
      <div className="ic-invest-bar">
        <span>
          本局投入 <b><CoinIcon size={13} />{fmtCompact(spent)}</b>
        </span>
        <span className="r">机会 {bidsLeftFor(fa, myId)} / {fa.bidChances} · 仍可出价 {activeCompetitors} 人</span>
      </div>

      <div className="ic-hammer-box">
        <div className="ic-cur-label">
          <span>{fa.highBidderId ? '当前最高出价' : '尚未有人出价（起拍价）'}</span>
          <span>步长 {fmtCompact(incrementFor(fa.currentPrice))}</span>
        </div>
        <motion.div
          key={`${fa.currentPrice}-${fa.highBidderId ?? 'none'}`}
          className="ic-cur-val"
          initial={reduceMotion ? false : { scale: 1.06, opacity: 0.6 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          title={fmtMoney(fa.currentPrice)}
        >
          <CoinIcon size={22} />
          <span>{fmtCompact(fa.currentPrice)}</span>
          {leader ? <em className="ic-leader-chip">{leader.id === myId ? '你' : leader.name} 领先</em> : null}
        </motion.div>
      </div>

      {myTurn ? (
        <div className="ic-fa-controls">
          <div className="ic-fa-turn-row">
            <span className="ic-turn-tag">轮到你出价</span>
            <div className="fa-timer" role="timer" aria-label={`剩余思考时间 ${fmtClock(remainMs)}`}>
              <div className="fa-timer-track">
                <motion.div
                  className={`fa-timer-fill${remainMs < 6000 ? ' is-low' : ''}`}
                  initial={false}
                  animate={{ width: `${remainPct}%` }}
                  transition={{ duration: 0.2, ease: 'linear' }}
                />
              </div>
              <span className={`fa-timer-text${remainMs < 6000 ? ' is-low' : ''}`}>{fmtClock(remainMs)}</span>
            </div>
          </div>
          <div className="ic-bid-input-row">
            <label className="ic-bid-input-wrap">
              <span>¥</span>
              <input
                ref={inputRef}
                className="fa-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder={`最低 ${min}`}
                aria-label="出价金额"
                aria-invalid={!check.ok}
              />
            </label>
            <button
              type="button"
              className="ic-pill-btn ic-min-btn"
              title="填入最低合法出价（快捷键：空格）"
              onClick={(e) => {
                setAmountStr(String(min));
                e.currentTarget.blur();
                playSound('click');
              }}
            >
              最低
            </button>
          </div>
          <button
            type="button"
            className="ic-pill-btn lime ic-bid-submit"
            disabled={!check.ok}
            title="提交出价（快捷键：Enter）"
            onClick={(e) => {
              e.currentTarget.blur();
              if (parsed !== null && check.ok) humanFinalBid(parsed);
            }}
          >
            确认出价 {check.ok ? fmtCompact(parsed ?? min) : fmtCompact(min)}
          </button>
          <div className="ic-pass-exit-row">
            <button
              type="button"
              className="ic-pill-btn"
              title="跳过本轮出价；若再次轮到你且机会未用完仍可出价（快捷键 P）"
              onClick={(e) => {
                e.currentTarget.blur();
                humanFinalPass();
              }}
            >
              跳过本轮{compact ? ' P' : ''}
            </button>
            <button
              type="button"
              className={`ic-pill-btn ic-exit-btn${confirmExit ? ' is-confirm' : ''}`}
              title="彻底退出本件盲盒的最终竞价，之后不再轮到你出价（若超出身价仍可获得分红）"
              onClick={(e) => {
                if (!confirmExit) {
                  setConfirmExit(true);
                  return;
                }
                e.currentTarget.blur();
                setConfirmExit(false);
                humanExitAuction();
              }}
            >
              {confirmExit ? '确认退出？' : '退出本场'}
            </button>
          </div>
          <div className={`ic-fa-validate${check.ok ? '' : ' is-bad'}`} role="status">
            {check.ok ? (compact ? `最低应价 ${fmtCompact(min)}` : validateFullMsg(parsed, min, bidsLeftFor(fa, myId))) : check.reason}
          </div>
        </div>
      ) : iPassedOut ? (
        <div className="fa-waiting ic-fa-waiting">
          <span className="ic-turn-tag is-muted">你已退出本场竞价</span>
          <p className="fa-wait-note">
            不再轮到你出价，落槌后自动揭晓结算；若最终成交价超过盲盒真实价值，你仍可分得红利。
          </p>
        </div>
      ) : (
        <div className="fa-waiting ic-fa-waiting">
          <span className="ic-turn-tag">{waitingPlayer ? `${waitingPlayer.id === myId ? '你' : waitingPlayer.name} 正在决策…` : '等待落槌…'}</span>
          <p className="fa-wait-note">
            {iAmLeader
              ? '你正领先最高价，无需再出价：其他人不再跟进即落槌。'
              : `AI 正按估值与性格决策（已退出 ${passedOutCount} 人）。`}
          </p>
        </div>
      )}

      {!compact ? (
        <p className="fa-kbd-hint">
          <Kbd>空格</Kbd> 最低加价 · <Kbd>Enter</Kbd> 确认出价 · <Kbd>P</Kbd> 跳过本轮 ·「退出本场」彻底退出不再出价。
        </p>
      ) : null}
    </section>
  );
}

function validateFullMsg(parsed: number | null, min: number, left: number): string {
  return `将出价 ${fmtMoney(parsed ?? min)} · 消耗 1 次机会（剩 ${left} 次）`;
}
