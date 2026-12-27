import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import {
  bidsLeftFor,
  canPlayerAct,
  hasPassedOut,
  incrementFor,
  nextMinBid,
  rankFinalBids,
  validateFinalBid,
} from '../engine/auction';
import { FINAL_AUCTION_DURATION_MS, HUMAN_ID } from '../engine/constants';
import { playSound } from '../audio/sound';
import { useGameStore } from '../store/gameStore';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { fmtClock, fmtCompact, fmtMoney, parseBidInput } from '../utils/format';
import { Kbd } from './Kbd';
import { CoinIcon } from './IndustrialBits';

const MEDALS = ['1st', '2nd', '3rd', '4th'];

/** 最终拍卖：参考官方 Page 4 的 1st~4th 实时报价榜 + 固定加减档按钮 + 倒计时结束最高有效报价者得标 */
export function FinalAuctionPanel() {
  const game = useGameStore((s) => s.game);
  const humanFinalBid = useGameStore((s) => s.humanFinalBid);
  const humanFinalPass = useGameStore((s) => s.humanFinalPass);
  const humanExitAuction = useGameStore((s) => s.humanExitAuction);
  const compact = useCompactLandscape();
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineClockOffset = useGameStore((s) => s.onlineClockOffset);

  const faLive = game?.finalAuction ?? null;
  const myId = game?.selfId ?? HUMAN_ID;
  const human = game?.players.find((p) => p.id === myId);
  const min = faLive ? nextMinBid(faLive) : 0;
  const canBidNow = Boolean(faLive && !faLive.finished && human && canPlayerAct(faLive, myId, human.coins).can);

  const [amountStr, setAmountStr] = useState<string>(() => String(min));
  const [now, setNow] = useState<number>(() => Date.now());
  const [confirmExit, setConfirmExit] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const priceKey = faLive ? `${faLive.totalBids}:${faLive.currentPrice}:${faLive.highBidderId ?? 'none'}:${faLive.finished}` : 'none';

  useEffect(() => {
    setConfirmExit(false);
    if (faLive && !faLive.finished) setAmountStr(String(nextMinBid(faLive)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceKey]);

  useEffect(() => {
    if (!confirmExit) return;
    const t = setTimeout(() => setConfirmExit(false), 3500);
    return () => clearTimeout(t);
  }, [confirmExit]);

  useEffect(() => {
    if (!faLive || faLive.finished) return;
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(iv);
  }, [faLive?.finished, priceKey]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'p' && e.key !== 'P') return;
      const st = useGameStore.getState();
      if (st.phase !== 'FINAL_AUCTION' || st.modal !== null) return;
      const g = st.game;
      const f = g?.finalAuction;
      const selfId = g?.selfId ?? HUMAN_ID;
      const h = g?.players.find((p) => p.id === selfId);
      if (!g || !f || !h || f.finished || f.highBidderId === selfId) return;

      const target = e.target as HTMLElement | null;
      const isButton = Boolean(target && (target.tagName === 'BUTTON' || target.closest('button') !== null));
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'));

      if (e.key === ' ') {
        if (isButton) return;
        e.preventDefault();
        // 官方规则：「最低出价」直接以当前允许的最小加价额出价
        const amount = nextMinBid(f);
        const chk = validateFinalBid(f, selfId, amount, h.coins);
        if (chk.ok) st.humanFinalBid(amount);
        else {
          st.toast(chk.reason, 'danger');
          playSound('lose');
        }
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
        if (check.ok) st.humanFinalBid(amount);
        else {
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

  const ranks = rankFinalBids(fa);
  const iPassedOut = hasPassedOut(fa, myId);
  const iAmLeader = fa.highBidderId === myId;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;

  const deadline = game.turnDeadline;
  const remainMs = deadline !== null ? Math.max(0, deadline - (onlineActive ? now + onlineClockOffset : now)) : FINAL_AUCTION_DURATION_MS;
  const remainPct = Math.max(0, Math.min(100, (remainMs / FINAL_AUCTION_DURATION_MS) * 100));

  const parsed = parseBidInput(amountStr);
  const check: { ok: true } | { ok: false; reason: string } =
    parsed === null ? { ok: false, reason: '金额格式不正确（例：230万）' } : validateFinalBid(fa, myId, parsed, human.coins);

  const adjustBy = (delta: number) => {
    const base = parsed !== null ? parsed : min;
    const next = Math.max(min, Math.min(human.coins, Math.round(base + delta)));
    setAmountStr(String(next));
    playSound('click');
  };

  return (
    <section className="panel phase-panel final-panel ic-phase" aria-label="最终拍卖">
      <div className="ic-invest-bar">
        <span>
          已投入 <b><CoinIcon size={12} />{fmtCompact(spent)}</b>
        </span>
        <span className="r">机会 {bidsLeftFor(fa, myId)}/{fa.bidChances}</span>
      </div>

      <div className="fa-rank-board" aria-label="实时报价排名">
        {ranks.map((r, i) => {
          const p = game.players.find((x) => x.id === r.playerId)!;
          return (
            <div
              key={r.playerId}
              className={`fa-rank-row rank-${i + 1}${r.isLeader ? ' is-top' : ''}${r.playerId === myId ? ' is-me' : ''}`}
            >
              <span className="fa-rank-medal">{MEDALS[i]}</span>
              <span className="fa-rank-name">{r.playerId === myId ? '你' : p.name}</span>
              <b className="fa-rank-bid">{r.amount > 0 ? fmtCompact(r.amount) : '未出价'}</b>
              {r.isLeader ? <span className="fa-crown" aria-label="当前领先">♛</span> : null}
            </div>
          );
        })}
      </div>

      <div className="fa-countdown-row" aria-label="最终拍卖倒计时">
        <span>{fa.highBidderId ? `最低应价 ${fmtCompact(min)}` : `起拍价 ${fmtCompact(min)}`}</span>
        <span className={`fa-cd-num${remainMs < 8000 && deadline !== null ? ' is-low' : ''}`}>
          {deadline !== null ? `⏱ ${fmtClock(remainMs)}` : '自由竞价中'}
        </span>
      </div>
      {deadline !== null ? (
        <div className="fa-timer-track fa-cd-track">
          <motion.div
            className={`fa-timer-fill${remainMs < 8000 ? ' is-low' : ''}`}
            initial={false}
            animate={{ width: `${remainPct}%` }}
            transition={{ duration: 0.2, ease: 'linear' }}
          />
        </div>
      ) : null}

      {canBidNow && !fa.finished ? (
        <div className="ic-fa-controls">
          <div className="fa-step-btns" role="group" aria-label="调整报价">
            <button type="button" className="fa-step-btn is-minus" onClick={() => adjustBy(-500_000)} title="减少 50 万">
              -50万
            </button>
            <button type="button" className="fa-step-btn" onClick={() => adjustBy(500_000)} title="增加 50 万">
              +50万
            </button>
            <button type="button" className="fa-step-btn" onClick={() => adjustBy(2_000_000)} title="增加 200 万">
              +200万
            </button>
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
              disabled={!validateFinalBid(fa, myId, min, human.coins).ok}
              title={`最低出价：直接以当前最小加价额 ${fmtMoney(min)} 出价（快捷键：空格）`}
              onClick={(e) => {
                e.currentTarget.blur();
                humanFinalBid(min);
              }}
            >
              {compact ? '最低' : '最低出价'}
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
            <button type="button" className="ic-pill-btn" onClick={(e) => { e.currentTarget.blur(); humanFinalPass(); }} title="本轮暂不跟价">
              不跟价{compact ? '' : ' P'}
            </button>
            <button
              type="button"
              className={`ic-pill-btn ic-exit-btn${confirmExit ? ' is-confirm' : ''}`}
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
            {check.ok
              ? compact
                ? `加价步长 ${fmtCompact(incrementFor(fa.currentPrice))}`
                : `将出价 ${fmtMoney(parsed ?? min)} · 剩 ${bidsLeftFor(fa, myId)} 次`
              : check.reason}
          </div>
        </div>
      ) : iPassedOut && !fa.finished ? (
        <div className="fa-waiting ic-fa-waiting">
          <span className="ic-turn-tag is-muted">你已退出本场竞价</span>
          <p className="fa-wait-note">等待倒计时结束落槌；若最终成交价超过盲盒价值，仍可分得红利。</p>
        </div>
      ) : iAmLeader && !fa.finished ? (
        <div className="fa-waiting ic-fa-waiting is-leader-hold">
          <span className="ic-turn-tag">♛ 你以 {fmtCompact(fa.currentPrice)} 领先全场</span>
          <p className="fa-wait-note">保持到倒计时结束即得标；被反超后可立即再出价。</p>
        </div>
      ) : (
        <div className="fa-waiting ic-fa-waiting">
          <span className="ic-turn-tag">{fa.finished ? '本场已落槌' : '暂不可出价'}</span>
          <p className="fa-wait-note">{fa.finished ? '正在进入揭晓…' : '出价次数已用完或余额不足最低应价，等待倒计时结束。'}</p>
        </div>
      )}

      {!compact ? (
        <p className="fa-kbd-hint">
          <Kbd>空格</Kbd> 最低出价 · <Kbd>Enter</Kbd> 确认出价 · 无需等回合，价高者得
        </p>
      ) : null}
    </section>
  );
}
