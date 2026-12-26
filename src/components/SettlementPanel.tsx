import { HUMAN_ID, VENUES } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { fmtMoney, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';
import { UnlockBanner } from './UnlockBanner';

/** 本局结算：收支明细表、超额分红说明、净收益与累计硬币、新解锁成就 */
export function SettlementPanel() {
  const game = useGameStore((s) => s.game);
  const season = useGameStore((s) => s.season);
  const pendingUnlocks = useGameStore((s) => s.pendingUnlocks);
  const proceed = useGameStore((s) => s.proceedFromSettlement);
  if (!game || !game.settlement) return null;

  const res = game.settlement;
  const venue = VENUES[game.venue];
  const winner = res.winnerId ? game.players.find((p) => p.id === res.winnerId) : undefined;
  const isLast = game.mode === 'season' && season.gamesPlayed >= season.totalGames;
  const nextLabel = game.mode === 'daily' ? '完成挑战 →' : isLast ? '赛季结算 →' : '选择下一场 →';
  const humanRow = res.rows.find((r) => r.playerId === HUMAN_ID)!;

  return (
    <section className="panel phase-panel settle-panel" aria-label="本局结算">
      <header className="phase-head">
        <div>
          <p className="kicker">
            {game.mode === 'daily' ? '每日挑战 · 单局结算' : `第 ${game.gameNumber} / ${game.totalGames} 局 · 收益结算`} · {venue.name}
          </p>
          <h2 className="panel-title">{winner ? `${winner.isHuman ? '你' : winner.name} 拍得盲盒` : '本场流拍'}</h2>
        </div>
        <span className="chip chip-gold">盲盒价值 {fmtMoney(res.boxValue)}</span>
      </header>

      <div className="settle-summary">
        <div>
          <span className="lbl">成交价</span>
          <b>{res.flow === 'sold' ? fmtMoney(res.pricePaid) : '流拍 · ¥0'}</b>
        </div>
        <div>
          <span className="lbl">成交价超出身价</span>
          <b className={res.excess > 0 ? 'gold' : ''}>{fmtMoney(res.excess)}</b>
        </div>
        <div>
          <span className="lbl">每位未获拍者分红</span>
          <b className={res.dividendBase > 0 ? 'gold' : ''}>{fmtMoney(res.dividendBase)}</b>
        </div>
        <div>
          <span className="lbl">你的本局净收益</span>
          <b className={humanRow.net > 0 ? 'pos' : humanRow.net < 0 ? 'neg' : ''}>{fmtSigned(humanRow.net)}</b>
        </div>
      </div>

      {res.excess > 0 ? (
        <p className="settle-note">
          成交价高于盲盒真实价值 {fmtMoney(res.excess)}：按规则由其余 3 名未获拍玩家均分（每人 {fmtMoney(res.dividendBase)}
          ，除不尽的余数按座位顺序补足到元），获拍者不获得返还。
        </p>
      ) : null}
      {res.flow === 'unsold' ? (
        <p className="settle-note">流拍：无成交价、无分红；所有玩家只承担入场费与已花线索费 / 提前竞拍费。</p>
      ) : null}

      <div className="table-wrap">
        <table className="settle-table">
          <thead>
            <tr>
              <th>玩家</th>
              <th>入场费</th>
              <th>线索费</th>
              <th>提前竞拍</th>
              <th>成交价</th>
              <th>盲盒价值</th>
              <th>分红</th>
              <th>净收益</th>
              <th>累计硬币</th>
            </tr>
          </thead>
          <tbody>
            {game.players.map((p) => {
              const row = res.rows.find((r) => r.playerId === p.id);
              if (!row) return null;
              return (
                <tr key={p.id} className={p.isHuman ? 'is-you' : ''}>
                  <td>
                    <span className="settle-player">
                      <Avatar persona={p.persona} size={22} />
                      <span>{p.isHuman ? '你' : p.name}</span>
                    </span>
                  </td>
                  <td className="is-cost">-{fmtMoney(row.entryFee)}</td>
                  <td className={row.clueSpend > 0 ? 'is-cost' : 'is-zero'}>{row.clueSpend > 0 ? `-${fmtMoney(row.clueSpend)}` : '—'}</td>
                  <td className={row.earlyBidFee > 0 ? 'is-cost' : 'is-zero'}>{row.earlyBidFee > 0 ? `-${fmtMoney(row.earlyBidFee)}` : '—'}</td>
                  <td className={row.pricePaid > 0 ? 'is-cost' : 'is-zero'}>{row.pricePaid > 0 ? `-${fmtMoney(row.pricePaid)}` : '—'}</td>
                  <td className={row.boxValue > 0 ? 'is-gain' : 'is-zero'}>{row.boxValue > 0 ? `+${fmtMoney(row.boxValue)}` : '—'}</td>
                  <td className={row.dividend > 0 ? 'is-gain' : 'is-zero'}>{row.dividend > 0 ? `+${fmtMoney(row.dividend)}` : '—'}</td>
                  <td className={`net ${row.net > 0 ? 'pos' : row.net < 0 ? 'neg' : ''}`}>{fmtSigned(row.net)}</td>
                  <td className={p.cumulative > 0 ? 'pos' : p.cumulative < 0 ? 'neg' : ''}>{fmtSigned(p.cumulative)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="settle-formula">
        净收益公式：获拍者 = 盲盒真实价值 − 成交价 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费；未获拍者 = 均分分红 − 入场费 − 线索费 − 提前竞拍费。
      </p>

      <UnlockBanner ids={pendingUnlocks} />

      <div className="phase-actions">
        <span className="phase-status">
          {game.mode === 'season'
            ? `赛季累计（你）：${fmtSigned(season.players[HUMAN_ID]?.cumulative ?? 0)} · 进度 ${season.gamesPlayed} / ${season.totalGames}`
            : '每日挑战结果已记入今日最佳（不影响赛季累计）'}
        </span>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => proceed()}>
          {nextLabel}
        </button>
      </div>
    </section>
  );
}
