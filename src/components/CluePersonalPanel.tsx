import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL, MAX_ROUNDS } from '../engine/constants';
import { clueTextForFact } from '../engine/clues';
import { useGameStore } from '../store/gameStore';
import { fmtCompact, fmtMoney } from '../utils/format';
import { ClueEmblemTile, CoinIcon, clueKindDesc } from './IndustrialBits';

/** 阶段一：个人线索选购（3 条竖排行卡，买下后直接在行内揭示内容，仅自己可见） */
export function CluePersonalPanel() {
  const onlineActive = useGameStore((s) => s.onlineActive);
  const onlineMeta = useGameStore((s) => s.onlineMeta);
  const game = useGameStore((s) => s.game);
  const buyPersonalClue = useGameStore((s) => s.buyPersonalClue);
  const skipPersonalClue = useGameStore((s) => s.skipPersonalClue);
  const openModal = useGameStore((s) => s.openModal);
  if (!game) return null;

  const myId = game.selfId ?? 'you';
  const human = game.players.find((p) => p.id === myId)!;
  const offers = game.personal.offers;
  const boughtId = game.personal.boughtOfferId;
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

      {offers.length === 0 ? (
        <div className="ic-empty-box">线索池已见底，本回合没有个人线索可买。</div>
      ) : (
        <div className="ic-offer-list">
          {offers.map((offer) => {
            const isBought = boughtId === offer.id;
            const otherBought = boughtId !== null && !isBought;
            const tooPoor = human.coins < offer.price;
            const soldOut = Boolean(offer.soldOut);
            const disabled = boughtId !== null || tooPoor || soldOut;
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
                      <em>{boughtText}</em>
                    ) : (
                      <>
                        <em>{CLUE_KIND_LABEL[offer.kind]}</em>：{clueKindDesc(offer.kind)}
                      </>
                    )}
                  </div>
                  <div className="ic-offer-act">
                    <span className="ic-price-pill" title={fmtMoney(offer.price)}>
                      <CoinIcon size={13} />
                      {fmtCompact(offer.price)}
                    </span>
                    <span className="ic-offer-inline-note">{isBought ? '仅你可见' : soldOut ? '他人已购' : `${CLUE_GRADE_LABEL[offer.grade]}`}</span>
                    <button
                      type="button"
                      className={`ic-pill-btn ic-buy-btn${!disabled ? ' lime' : ''}`}
                      disabled={disabled}
                      title={soldOut ? '该候选已被其他玩家抢先买走，可选其它线索' : tooPoor && !boughtId ? `余额不足（需 ${fmtMoney(offer.price)}）` : `购买该线索，立即扣费 ${fmtMoney(offer.price)}`}
                      onClick={() => buyPersonalClue(offer.id)}
                    >
                      {isBought ? '已购入' : soldOut ? '被买走' : otherBought ? '未选择' : tooPoor ? '余额不足' : '购买'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="ic-quota-line">
        {offers.length === 0 ? '本回合无可购线索' : onlineActive && onlineMeta ? `本轮已购 ${boughtId ? 1 : 0} / 1 · 已就绪 ${onlineMeta.readyCount}/${onlineMeta.humanCount}` : `本轮已购 ${boughtId ? 1 : 0} / 1`}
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
          title={onlineActive && onlineMeta?.iAmReady ? '你已就绪，等待其他玩家就绪或超时自动进入' : undefined}
          onClick={() => skipPersonalClue()}
        >
          {onlineActive && onlineMeta?.iAmReady ? `已就绪 (${onlineMeta.readyCount}/${onlineMeta.humanCount})` : onlineActive ? (boughtId ? '继续 »' : '就绪并继续 »') : boughtId ? '继续 »' : offers.length === 0 ? '继续 »' : '跳过并继续 »'}
        </button>
      </div>
    </section>
  );
}
