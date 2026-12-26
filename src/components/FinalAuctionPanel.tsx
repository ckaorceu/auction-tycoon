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
import { fmtClock, fmtMoney, parseBidInput } from '../utils/format';
import { Avatar } from './Avatar';
import { Kbd } from './Kbd';

/** 最终拍卖：英式公开加价，5 次出价机会，20 秒回合倒计时，支持空格 / Enter / P */
export function FinalAuctionPanel() {
  const game = useGameStore((s) => s.game);
  const humanFinalBid = useGameStore((s) => s.humanFinalBid);
  const humanFinalPass = useGameStore((s) => s.humanFinalPass);
  const humanExitAuction = useGameStore((s) => s.humanExitAuction);
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);

  const faLive = game?.finalAuction ?? null;
  const human = game?.players.find((p) => p.isHuman);
  const actor = faLive && !faLive.finished ? actorIdOf(faLive) : null;
  const myTurn = Boolean(faLive && !faLive.finished && actor === HUMAN_ID && human && canPlayerAct(faLive, actor, human.coins).can);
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
      const h = g?.players.find((p) => p.isHuman);
      if (!g || !f || !h || f.finished) return;
      if (actorIdOf(f) !== HUMAN_ID) return;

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
        const check = validateFinalBid(f, HUMAN_ID, amount, h.coins);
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
  const iPassedOut = hasPassedOut(fa, HUMAN_ID);
  const iAmLeader = fa.highBidderId === HUMAN_ID;

  const deadline = game.turnDeadline;
  const remainMs = deadline !== null ? Math.max(0, deadline - now) : HUMAN_TURN_MS;
  const remainPct = Math.max(0, Math.min(100, (remainMs / HUMAN_TURN_MS) * 100));

  const parsed = parseBidInput(amountStr);
  const check: { ok: true } | { ok: false; reason: string } =
    parsed === null
      ? { ok: false, reason: '请输入合法金额：例如 2300000 或 230万' }
      : validateFinalBid(fa, HUMAN_ID, parsed, human.coins);
  const waitingPlayer = game.players.find((p) => p.id === actor);
  const validateMsg: string = check.ok
    ? `将出价 ${fmtMoney(parsed ?? min)}：消耗 1 次出价机会（剩余 ${bidsLeftFor(fa, HUMAN_ID)} 次）；若拍下需支付成交价。`
    : check.reason;

  return (
    <section className="panel phase-panel final-panel" aria-label="最终拍卖">
      <header className="phase-head">
        <div>
          <p className="kicker">最终拍卖 · 英式公开加价</p>
          <h2 className="panel-title">落槌之前</h2>
        </div>
        <div className="fa-head-chips">
          <span className="chip">起拍价 {fmtMoney(fa.startPrice)}</span>
          <span className="chip">本档加价 {fmtMoney(incrementFor(fa.currentPrice))}</span>
        </div>
      </header>

      <div className="fa-stage">
        <div className="fa-price-block">
          <span className="lbl">{fa.highBidderId ? '当前最高价' : '尚未有人出价'}</span>
          <motion.div
            key={`${fa.currentPrice}-${fa.highBidderId ?? 'none'}`}
            className="fa-price"
            initial={reduceMotion ? false : { scale: 1.12, opacity: 0.55 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            {fmtMoney(fa.currentPrice)}
          </motion.div>
          <div className="fa-leader">
            {leader ? (
              <>
                <Avatar persona={leader.persona} size={26} />
                <span>
                  <b>{leader.isHuman ? '你' : leader.name}</b> 领先
                </span>
              </>
            ) : (
              <span className="fa-none">无人出价 · 若全场都不应价将流拍</span>
            )}
          </div>
        </div>
        <dl className="fa-meta">
          <div>
            <dt>下一口最低应价</dt>
            <dd>{fmtMoney(min)}</dd>
          </div>
          <div>
            <dt>有效出价</dt>
            <dd>{fa.totalBids} 次</dd>
          </div>
          <div>
            <dt>仍可出价 / 已退出</dt>
            <dd>
              {activeCompetitors} / {passedOutCount} 人
            </dd>
          </div>
          <div>
            <dt>你的余额 / 剩余机会</dt>
            <dd>
              {fmtMoney(human.coins)} / {bidsLeftFor(fa, HUMAN_ID)} 次
            </dd>
          </div>
        </dl>
      </div>

      {myTurn ? (
        <div className="fa-controls">
          <div className="fa-turn-row">
            <span className="tag tag-turn">轮到你出价</span>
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
          <div className="fa-input-row">
            <label className="fa-input-wrap">
              <span className="fa-input-prefix">¥</span>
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
              <span className="fa-input-unit">元</span>
            </label>
            <div className="fa-btns">
              <button
                type="button"
                className="btn btn-ghost"
                title="把输入框填为最低合法出价（快捷键：空格）"
                onClick={(e) => {
                  setAmountStr(String(min));
                  e.currentTarget.blur();
                  playSound('click');
                }}
              >
                最低加价 <Kbd>空格</Kbd>
              </button>
              <button
                type="button"
                className="btn btn-primary fa-confirm"
                disabled={!check.ok}
                title="提交出价（快捷键：Enter）"
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (parsed !== null && check.ok) humanFinalBid(parsed);
                }}
              >
                确认出价 <Kbd>Enter</Kbd>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                title="跳过本轮出价；若再次轮到你且机会未用完仍可出价（快捷键：P）"
                onClick={(e) => {
                  e.currentTarget.blur();
                  humanFinalPass();
                }}
              >
                跳过本轮 <Kbd>P</Kbd>
              </button>
              <button
                type="button"
                className={`btn ${confirmExit ? 'btn-danger' : 'btn-ghost btn-danger-ghost'}`}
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
          </div>
          <div className={`fa-validate${check.ok ? ' is-ok' : ' is-bad'}`} role="status">
            {validateMsg}
          </div>
        </div>
      ) : iPassedOut ? (
        <div className="fa-waiting fa-exited">
          <span className="tag">你已退出本场竞价</span>
          <span className="fa-wait-note">
            你不再参与本件盲盒的出价，无需继续操作，落槌后自动进入揭晓与结算；若最终成交价超过盲盒真实价值，你仍可按规则分得红利。
          </span>
        </div>
      ) : (
        <div className="fa-waiting">
          <span className="tag tag-turn">
            {waitingPlayer ? `${waitingPlayer.isHuman ? '你' : waitingPlayer.name} 正在决策…` : '等待落槌…'}
          </span>
          <span className="fa-wait-note">
            {iAmLeader
              ? '你正领先当前最高价，无需再出价：只要其他出价者都不再跟进（跳过本轮或退出），即刻落槌成交。'
              : 'AI 正结合自己的估值、剩余次数、余额与性格决定出价或本轮不出价——留意日志里的性格标签。'}
          </span>
        </div>
      )}

      <div className="fa-chances" aria-label="各方出价机会">
        {game.players.map((p) => {
          const used = fa.bidsUsed[p.id] ?? 0;
          const left = Math.max(0, fa.bidChances - used);
          const out = hasPassedOut(fa, p.id);
          return (
            <div
              key={p.id}
              className={`fa-chance${fa.highBidderId === p.id ? ' is-leader' : ''}${p.isHuman ? ' is-you' : ''}${out ? ' is-out' : ''}`}
            >
              <Avatar persona={p.persona} size={22} />
              <span className="fa-chance-name">
                {p.isHuman ? '你' : p.name}
                {out ? '（已退出）' : ''}
              </span>
              <span className="fa-chance-dots" title={`剩余 ${left} / ${fa.bidChances} 次出价机会`}>
                {Array.from({ length: fa.bidChances }, (_, i) => (
                  <i key={i} className={i < left ? 'on' : 'off'} />
                ))}
              </span>
            </div>
          );
        })}
      </div>

      <p className="fa-kbd-hint" title="P 本轮不出价；所有竞争者跳过一轮或均无力出价时落槌">
        <Kbd>空格</Kbd> 最低加价 · <Kbd>Enter</Kbd> 确认出价 · <Kbd>P</Kbd> 跳过本轮（稍后可再出价）·「退出本场」彻底退出不再出价。
        所有还能出价的竞争者都跳过一轮无人加价、或除领先者外均无力出价时立即落槌。
      </p>
    </section>
  );
}
