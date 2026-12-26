import { CLUE_KIND_LABEL, MAX_ROUNDS } from '../engine/constants';
import { clueTextForFact } from '../engine/clues';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ClueCard, GradeChip, KindGlyph } from './ClueCard';
import { useCompactLandscape } from '../hooks/useCompactLandscape';

/** 阶段一：个人线索选购（3 选 1，购买后翻牌揭示，仅自己可见） */
export function CluePersonalPanel() {
  const game = useGameStore((s) => s.game);
  const buyPersonalClue = useGameStore((s) => s.buyPersonalClue);
  const skipPersonalClue = useGameStore((s) => s.skipPersonalClue);
  const compact = useCompactLandscape();
  if (!game) return null;

  const human = game.players.find((p) => p.isHuman)!;
  const offers = game.personal.offers;
  const boughtId = game.personal.boughtOfferId;
  const boughtOffer = offers.find((o) => o.id === boughtId) ?? null;
  const boughtFact = boughtOffer ? game.box.facts.find((f) => f.id === boughtOffer.factId) : null;
  const boughtText = boughtOffer && boughtFact ? clueTextForFact(game.box, boughtFact) : null;

  return (
    <section className="panel phase-panel personal-panel" aria-label="个人线索选购">
      <header className="phase-head">
        <div>
          <p className="kicker">
            第 {game.round} / {MAX_ROUNDS} 回合
          </p>
          <h2 className="panel-title">个人线索选购</h2>
        </div>
        <span className="chip">可用余额 {fmtMoney(human.coins)}</span>
      </header>
      <p className="phase-note">
        {compact
          ? '每回合限购 1 条，买下后仅你可见；线索费实时从余额扣除。'
          : '每回合 3 条候选，每人限购 1 条；买下前只可见类型与品级，买下后内容仅你可见。三名 AI 也已各自决定是否购买（你只能看到他们的品级与花费）。'}
      </p>

      <div className="offer-grid">
        {offers.map((offer) => {
          const isBought = boughtId === offer.id;
          const otherBought = boughtId !== null && !isBought;
          const tooPoor = human.coins < offer.price;
          const disabled = boughtId !== null || tooPoor;
          return (
            <ClueCard
              key={offer.id}
              kind={offer.kind}
              grade={offer.grade}
              faceUp={isBought}
              text={isBought ? boughtText : null}
              hiddenHint="买下后仅你可见"
              className="offer-card"
              highlight={isBought}
              dimmed={otherBought}
              footer={
                <button
                  type="button"
                  className={`btn btn-sm ${isBought ? 'btn-soft' : 'btn-primary'}`}
                  disabled={disabled}
                  onClick={() => buyPersonalClue(offer.id)}
                >
                  {isBought ? '✓ 已购入' : otherBought ? '本回合未选择' : tooPoor ? '余额不足' : `购买 ${fmtMoney(offer.price)}`}
                </button>
              }
            >
              {!compact ? (
                <div className="offer-meta">
                  <span className="offer-kind">
                    <KindGlyph kind={offer.kind} />
                    {CLUE_KIND_LABEL[offer.kind]}
                  </span>
                  <span className="offer-price">{fmtMoney(offer.price)}</span>
                </div>
              ) : null}
            </ClueCard>
          );
        })}
      </div>

      {boughtOffer && boughtText && !compact ? (
        <p className="personal-result">
          <GradeChip grade={boughtOffer.grade} small /> 你已购入并掌握：<b>{boughtText}</b>
          <span className="personal-result-side">{compact ? `已扣 ${fmtMoney(boughtOffer.price)}` : `花费 ${fmtMoney(boughtOffer.price)}（已从可用余额扣除）· 估值区间已更新`}</span>
        </p>
      ) : !compact ? (
        <p className="personal-hint">不买也可以：把硬币留给最终拍卖，或等共享线索与珍贵线索拍卖。每回合只有一次购买机会。</p>
      ) : null}

      <div className="phase-actions">
        <span className="phase-status">
          {offers.length === 0 ? '线索池已见底，本回合没有个人线索可买。' : boughtId ? '本回合选购完成，进入共享线索公示。' : '可以直接跳过选购，进入共享线索公示。'}
        </span>
        <button type="button" className="btn btn-primary" onClick={() => skipPersonalClue()}>
          {boughtId ? '进入共享线索公示 →' : '跳过选购，进入共享线索公示 →'}
        </button>
      </div>
    </section>
  );
}
