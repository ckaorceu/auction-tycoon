import { useEffect, useState } from 'react';
import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL, MAX_ROUNDS, PERSONAL_CLUE_DURATION_MS } from '../engine/constants';
import { clueTextForFact } from '../engine/clues';
import { useCluePhaseClock } from '../hooks/useCluePhaseClock';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { ClueEmblemTile, CoinIcon, clueKindDesc } from './IndustrialBits';

const FIRST_HINT_KEY = 'auction-tycoon-first-clue-hint-v1';

/** 阶段一：个人线索选购（官方规则：3 选 1，买后仅本人可见且与「继续」分离；他人只见品级；倒计时结束自动推进） */
export function CluePersonalPanel() {
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineMeta = useGameStore((s) => s.onlineMeta);
  const game = useGameStore((s) => s.game);
  const buyPersonalClue = useGameStore((s) => s.buyPersonalClue);
  const skipPersonalClue = useGameStore((s) => s.skipPersonalClue);
  const openModal = useGameStore((s) => s.openModal);
  const { seconds, pct } = useCluePhaseClock(PERSONAL_CLUE_DURATION_MS);
  const [hintDismissed, setHintDismissed] = useState(() => {
    try {
      return localStorage.getItem(FIRST_HINT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const dismissHint = (): void => {
    setHintDismissed(true);
    try {
      localStorage.setItem(FIRST_HINT_KEY, '1');
    } catch {
      // ignore
    }
  };
  const boughtId = game?.personal.boughtOfferId ?? null;
  useEffect(() => {
    if (boughtId && !hintDismissed) dismissHint();
  }, [boughtId, hintDismissed]);
  if (!game) return null;

  const myId = game.selfId ?? 'you';
  const human = game.players.find((p) => p.id === myId)!;
  const offers = game.personal.offers;
  const boughtOffer = offers.find((o) => o.id === boughtId) ?? null;
  const boughtFact = boughtOffer ? game.box.facts.find((f) => f.id === boughtOffer.factId) : null;
  const boughtText = game.mode === 'online' ? (game.onlineBoughtText ?? null) : boughtOffer && boughtFact ? clueTextForFact(game.box, boughtFact) : null;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;
  const knownCount = Object.keys(game.knowledge[myId] ?? {}).length;

  return (
    <section className="panel phase-panel personal-panel ic-phase" aria-label="个人线索选购">
      <div className="ic-invest-bar">
        <span>
          本局投入 <b><CoinIcon size={13} />{fmtCompact(spent)}</b>
        </span>
        <span className="r" title={`第 ${game.round} / ${MAX_ROUNDS} 回合 · 可用余额 ${fmtMoney(human.coins)}`}>
          可用 {fmtCompact(human.coins)}
        </span>
      </div>

      <div className="clue-phase-cd" aria-label="个人线索倒计时">
        <div className="clue-phase-cd-row">
          <span>阶段倒计时</span>
          <b className={seconds <= 10 ? 'is-low' : ''}>{seconds}s</b>
        </div>
        <div className="clue-phase-cd-track">
          <div className={`clue-phase-cd-fill${seconds <= 10 ? ' is-low' : ''}`} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {!hintDismissed && game.round === 1 && !boughtId ? (
        <div className="ic-first-hint" role="note">
          <span>💡 编号牌在箱下「待定位」栏，买到轮廓线索才进箱；点「?」查看新手速览</span>
          <button type="button" aria-label="关闭新手提示" title="不再显示" onClick={dismissHint}>×</button>
        </div>
      ) : null}

      {offers.length === 0 ? (
        <div className="ic-empty-box">线索池已见底，本回合没有个人线索可买。</div>
      ) : (
        <div className="ic-offer-list">
          {offers.map((offer) => {
            const isBought = boughtId === offer.id;
            const otherBought = boughtId !== null && !isBought;
            const tooPoor = human.coins < offer.price;
            const disabled = boughtId !== null || tooPoor;
            return (
              <div
                key={offer.id}
                className={`ic-offer-row${isBought ? ' is-bought' : ''}${otherBought ? ' is-dim' : ''}`}
                data-kind={offer.kind}
                data-grade={offer.grade}
              >
                <ClueEmblemTile kind={offer.kind} grade={offer.grade} hint={isBought ? 'OWN' : 'BUY'} />
                <div className="ic-offer-body">
                  <div className="ic-offer-q">
                    {isBought && boughtText ? (
                      <em className="clue-bought-reveal">{boughtText}</em>
                    ) : (
                      <>
                        <em>{offer.title ?? CLUE_KIND_LABEL[offer.kind]}</em>
                        {offer.stars ? <span className="clue-stars">★{offer.stars}</span> : null}
                      </>
                    )}
                  </div>
                  {!isBought || !boughtText ? (
                    <div className="ic-offer-sub" title={offer.preview ?? clueKindDesc(offer.kind)}>{offer.preview ?? clueKindDesc(offer.kind)}</div>
                  ) : null}
                  <div className="ic-offer-act">
                    <span className="ic-price-pill" title={fmtMoney(offer.price)}>
                      <CoinIcon size={13} />
                      {fmtCompact(offer.price)}
                    </span>
                    <span className="ic-offer-inline-note">{isBought ? '仅你可见' : CLUE_GRADE_LABEL[offer.grade]}</span>
                    <button
                      type="button"
                      className={`ic-pill-btn ic-buy-btn${!disabled ? ' lime' : ''}`}
                      disabled={disabled}
                      title={tooPoor && !boughtId ? `余额不足（需 ${fmtMoney(offer.price)}）` : `购买该线索，立即扣费 ${fmtMoney(offer.price)}`}
                      onClick={() => buyPersonalClue(offer.id)}
                    >
                      {isBought ? '已购入' : otherBought ? '未选择' : tooPoor ? '余额不足' : '购买'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="ic-quota-line">
        {boughtId
          ? '已购线索已写入估值，点「继续 »」进入公共线索'
          : onlineActive && onlineMeta
            ? `本轮已购 0 / 1 · 已继续 ${onlineMeta.readyCount}/${onlineMeta.humanCount}`
            : `本轮已购 0 / 1 · 已购买或公示的线索不再出现在候选中`}
      </div>
      <div className="ic-bottom-actions">
        <button type="button" className="ic-pill-btn" onClick={() => openModal('clues')}>
          已有线索{knownCount > 0 ? ` (${knownCount})` : ''}
        </button>
        <button
          type="button"
          className="ic-pill-btn lime"
          disabled={Boolean(onlineActive && onlineMeta?.iAmReady)}
          aria-label={boughtId ? '进入共享线索公示' : '跳过选购，进入共享线索公示'}
          title={onlineActive && onlineMeta?.iAmReady ? '你已点击继续，等待其他玩家继续或倒计时结束' : undefined}
          onClick={() => skipPersonalClue()}
        >
          {onlineActive && onlineMeta?.iAmReady
            ? `已继续 (${onlineMeta.readyCount}/${onlineMeta.humanCount})`
            : boughtId
              ? '继续 »'
              : onlineActive
                ? '不购买，继续 »'
                : offers.length === 0
                  ? '继续 »'
                  : '跳过并继续 »'}
        </button>
      </div>
    </section>
  );
}
