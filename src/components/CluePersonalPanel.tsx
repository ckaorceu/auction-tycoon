import { useEffect, useRef, useState } from 'react';
import { personalClueLimit } from '../engine/agents';
import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL, MAX_ROUNDS, PERSONAL_CLUE_DURATION_MS } from '../engine/constants';
import { clueTextForFact } from '../engine/clues';
import { attrCount, boxKnowledgeGroupCount } from '../engine/valuation';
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
  const boughtIds = game
    ? game.personal.boughtOfferIds && game.personal.boughtOfferIds.length > 0
      ? game.personal.boughtOfferIds
      : boughtId
        ? [boughtId]
        : []
    : [];
  const boughtRowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (boughtId && !hintDismissed) dismissHint();
  }, [boughtId, hintDismissed]);
  useEffect(() => {
    if (boughtId && boughtRowRef.current) {
      // 让已购卡片完整进入报价列表可视区（安卓触屏无 hover，正文必须直接可读）
      boughtRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  }, [boughtId]);
  if (!game) return null;

  const myId = game.selfId ?? 'you';
  const human = game.players.find((p) => p.id === myId)!;
  const offers = game.personal.offers;
  const limit = personalClueLimit(game.agentSkill ?? 'none', game.round);
  const boughtCount = boughtIds.length;
  const full = boughtCount >= limit;
  const spent = human.spend.entry + human.spend.personalClue + human.spend.preciousClue + human.spend.earlyBid;
  const freeLeft = game.agentSkill === 'pelois' ? Math.max(0, human.freeClueCredits ?? 0) : 0;
  const canFreeBuy = freeLeft > 0 && !full;
  const myK = game.knowledge[myId] ?? {};
  const itemKnown = Object.values(myK).filter((k) => attrCount(k) > 0 || k.exactPrice !== undefined).length;
  const bkGroups = boxKnowledgeGroupCount(game.boxKnowledge?.[myId]);

  return (
    <section className="panel phase-panel personal-panel ic-phase" aria-label="个人线索选购">
      <div className="ic-invest-bar">
        <span>
          本局投入 <b><CoinIcon size={13} />{fmtCompact(spent)}</b>
        </span>
        <span className="r" title={`第 ${game.round} / ${MAX_ROUNDS} 回合 · 可用余额 ${game.godMode ? '无限（上帝模式）' : fmtMoney(human.coins)}`}>
          可用 {game.godMode ? '∞' : fmtCompact(human.coins)}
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

      {!hintDismissed && game.round === 1 && boughtCount === 0 ? (
        <div className="ic-first-hint" role="note">
          <span><b className="hint-tag">TIP</b> 未定位编号在箱下停靠，买到轮廓线索后展开进网格</span>
          <button type="button" aria-label="关闭新手提示" title="不再显示" onClick={dismissHint}>×</button>
        </div>
      ) : null}

      {offers.length === 0 ? (
        <div className="ic-empty-box">线索池已见底，本回合没有个人线索可买。</div>
      ) : (
        <div className="ic-offer-list">
          {offers.map((offer) => {
            const isBought = boughtIds.includes(offer.id);
            const otherBought = !isBought && full;
            const useFree = canFreeBuy && !isBought && !otherBought;
            const tooPoor = !useFree && human.coins < offer.price;
            const disabled = full || tooPoor;
            const offerFact = isBought ? game.box.facts.find((f) => f.id === offer.factId) : null;
            const offerBoughtText =
              game.mode === 'online'
                ? (game.onlineBoughtText ?? null)
                : offerFact
                  ? clueTextForFact(game.box, offerFact)
                  : null;
            return (
              <div
                key={offer.id}
                ref={offer.id === boughtId ? boughtRowRef : undefined}
                className={`ic-offer-row${isBought ? ' is-bought' : ''}${otherBought ? ' is-dim' : ''}`}
                data-kind={offer.kind}
                data-grade={offer.grade}
              >
                <ClueEmblemTile kind={offer.kind} grade={offer.grade} hint={isBought ? 'OWN' : 'BUY'} />
                {isBought ? (
                  <div className="ic-offer-body ic-bought-body">
                    <div className="ic-bought-meta">
                      <em>{offer.title ?? CLUE_KIND_LABEL[offer.kind]}</em>
                      <span className="ic-bought-tag">已购入 · 仅你可见</span>
                    </div>
                    <div className="clue-bought-text">{offerBoughtText ?? '线索已写入知识库，可点下方「已有线索」查看完整详情。'}</div>
                  </div>
                ) : (
                  <div className="ic-offer-body">
                    <div className="ic-offer-text-col">
                      <div className="ic-offer-q">
                        <em>{offer.title ?? CLUE_KIND_LABEL[offer.kind]}</em>
                        {offer.stars ? <span className="clue-stars">★{offer.stars}</span> : null}
                        <span className="ic-grade-mini">{CLUE_GRADE_LABEL[offer.grade]}</span>
                      </div>
                      <div className="ic-offer-sub">{offer.preview ?? clueKindDesc(offer.kind)}</div>
                    </div>
                    <div className="ic-offer-act">
                      {useFree ? (
                        <span className="ic-price-pill is-free" title={`原价 ${fmtMoney(offer.price)} · 佩洛伊斯免费线索剩余 ${freeLeft} 次`}>
                          免费
                        </span>
                      ) : (
                        <span className="ic-price-pill" title={fmtMoney(offer.price)}>
                          <CoinIcon size={13} />
                          {fmtCompact(offer.price)}
                        </span>
                      )}
                      <span className="ic-offer-inline-note">
                        {useFree ? `免费剩${freeLeft}` : CLUE_GRADE_LABEL[offer.grade]}
                      </span>
                      <button
                        type="button"
                        className={`ic-pill-btn ic-buy-btn${!disabled ? ' lime' : ''}`}
                        disabled={disabled}
                        title={
                          tooPoor
                            ? `余额不足（需 ${fmtMoney(offer.price)}）`
                            : useFree
                              ? `使用佩洛伊斯免费线索（剩余 ${freeLeft} 次，不扣硬币）`
                              : `购买该线索，立即扣费 ${fmtMoney(offer.price)}`
                        }
                        onClick={() => buyPersonalClue(offer.id)}
                      >
                        {otherBought ? (limit > 1 ? '已购满' : '未选择') : tooPoor ? '余额不足' : useFree ? '免费购买' : '购买'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="ic-quota-line">
        {full
          ? limit > 1
            ? `本轮已购 ${boughtCount} / ${limit} · 已购满，点「继续 »」进入公共线索`
            : '已购线索已写入估值，点「继续 »」进入公共线索'
          : limit > 1
            ? `本轮已购 ${boughtCount} / ${limit} · 菲欧妮额外线索：第 1 回合可购 2 条`
            : onlineActive && onlineMeta
              ? `本轮已购 ${boughtCount} / 1 · 已继续 ${onlineMeta.readyCount}/${onlineMeta.humanCount}`
              : freeLeft > 0
                ? `本轮已购 ${boughtCount} / 1 · 佩洛伊斯免费线索剩余 ${freeLeft} / 3 次`
                : `本轮已购 ${boughtCount} / 1 · 已购买或公示的线索不再出现`}
      </div>
      <div className="ic-bottom-actions">
        <button
          type="button"
          className="ic-pill-btn"
          onClick={() => openModal('clues')}
          title="查看已掌握的单品属性与全仓账簿明细"
        >
          已有线索{itemKnown + bkGroups > 0 ? ` (${itemKnown + bkGroups})` : ''}
        </button>
        <button
          type="button"
          className="ic-pill-btn lime"
          disabled={Boolean(onlineActive && onlineMeta?.iAmReady)}
          aria-label={boughtCount > 0 ? '进入共享线索公示' : '跳过选购，进入共享线索公示'}
          title={onlineActive && onlineMeta?.iAmReady ? '你已点击继续，等待其他玩家继续或倒计时结束' : undefined}
          onClick={() => skipPersonalClue()}
        >
          {onlineActive && onlineMeta?.iAmReady
            ? `已继续 (${onlineMeta.readyCount}/${onlineMeta.humanCount})`
            : boughtCount > 0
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
