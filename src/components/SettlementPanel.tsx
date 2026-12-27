import { HUMAN_ID, VENUES } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { useMpUiStore, mpController } from '../online/mpController';
import { fmtCompact, fmtCompactSigned, fmtMoney, fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { UnlockBanner } from './UnlockBanner';

/** 本局结算：6 列紧凑收支表（手机端无需横向滚动）、逐项费用折叠明细、超额分红说明 */
export function SettlementPanel() {
  const onlineMeta = useGameStore((s) => s.onlineMeta);
  const onlineActive = useGameStore((s) => s.onlineActive);
  const challengeActive = useGameStore((s) => s.challengeActive);
  const challengeResult = useGameStore((s) => s.challengeResult);
  const openMpBoard = useMpUiStore((s) => s.openBoardModal);
  const game = useGameStore((s) => s.game);
  const season = useGameStore((s) => s.season);
  const pendingUnlocks = useGameStore((s) => s.pendingUnlocks);
  const proceed = useGameStore((s) => s.proceedFromSettlement);
  const openModal = useGameStore((s) => s.openModal);
  const compact = useCompactLandscape();
  if (!game || !game.settlement) return null;
  void openMpBoard;

  const res = game.settlement;
  const venue = VENUES[game.venue];
  const winner = res.winnerId ? game.players.find((p) => p.id === res.winnerId) : undefined;
  const isLast = game.mode === 'season' && season.gamesPlayed >= season.totalGames;
  const myId = game.selfId ?? HUMAN_ID;
  const myPlayer = game.players.find((p) => p.id === myId) ?? game.players[0]!;
  const nextLabel = game.mode === 'online' ? (onlineMeta?.isHost ? '再来一局 »' : '等待房主再来一局') : game.mode === 'daily' ? '完成挑战 →' : isLast ? '赛季结算 →' : '选择下一场 →';
  const humanRow = res.rows.find((r) => r.playerId === myId)!;

  return (
    <section className="panel phase-panel settle-panel" aria-label="本局结算">
      <header className="phase-head">
        <div>
          <p className="kicker">
            {game.mode === 'online' ? `联机对战 · 第 ${game.gameNumber} 局 · 结算` : game.mode === 'daily' ? '每日挑战 · 单局结算' : `第 ${game.gameNumber} / ${game.totalGames} 局 · 收益结算`} · {venue.name}
          </p>
          <h2 className="panel-title">{winner ? `${winner.id === myId ? '你' : winner.name} 拍得盲盒` : '本场流拍'}</h2>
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
          {compact
            ? `超出身价 ${fmtMoney(res.excess)} 由 3 名未获拍者均分（基准每人 ${fmtMoney(res.dividendBase)}）`
            : `成交价高于盲盒真实价值 ${fmtMoney(res.excess)}：超出部分由其余 3 名未获拍玩家均分（基准每人 ${fmtMoney(res.dividendBase)}，除不尽的元级余数按座位顺序补足），获拍者不获得返还。`}
        </p>
      ) : null}
      {res.flow === 'unsold' ? (
        <p className="settle-note">
          {compact ? '流拍：无成交价与分红，已扣费用不退。' : '流拍：无成交价、无分红；所有玩家承担已实时扣除的入场费与线索费 / 提前竞拍费。'}
        </p>
      ) : null}

      <div className="table-wrap settle-wrap">
        <table className="settle-table">
          <colgroup>
            <col className="col-player" />
            <col className="col-val" />
            <col className="col-div" />
            <col className="col-cost" />
            <col className="col-net" />
            <col className="col-cum" />
          </colgroup>
          <thead>
            <tr>
              <th>玩家</th>
              <th title="获拍者计入藏品的真实价值">藏品价值</th>
              <th title="成交价超出身价时未获拍者分得的部分">分红</th>
              <th title="成交价 + 入场费 + 线索费 + 提前竞拍费">成交+费用</th>
              <th>净收益</th>
              <th title="累计硬币">累计</th>
            </tr>
          </thead>
          <tbody>
            {game.players.map((p) => {
              const row = res.rows.find((r) => r.playerId === p.id);
              if (!row) return null;
              const totalDeduct = row.pricePaid + row.entryFee + row.clueSpend + row.earlyBidFee;
              const detail = `成交价 ${fmtMoney(row.pricePaid)} + 入场费 ${fmtMoney(row.entryFee)} + 线索费 ${fmtMoney(row.clueSpend)} + 提前竞拍费 ${fmtMoney(row.earlyBidFee)} = ${fmtMoney(totalDeduct)}`;
              return (
                <tr key={p.id} className={p.id === myId ? 'is-you' : ''}>
                  <td className="cell-player">
                    <span className="settle-player">
                      <Avatar persona={p.persona} size={20} text={p.persona === 'human' && p.id !== myId ? p.name.slice(0, 1) : undefined} />
                      <span>{p.id === myId ? '你' : p.name}</span>
                    </span>
                  </td>
                  <td
                    className={row.boxValue > 0 ? 'is-gain' : 'is-zero'}
                    title={`藏品价值 ${fmtMoney(row.boxValue)}`}
                  >
                    {row.boxValue > 0 ? `+${fmtCompact(row.boxValue)}` : '—'}
                  </td>
                  <td
                    className={row.dividend > 0 ? 'is-gain' : 'is-zero'}
                    title={`分红 ${fmtMoney(row.dividend)}`}
                  >
                    {row.dividend > 0 ? `+${fmtCompact(row.dividend)}` : '—'}
                  </td>
                  <td className="is-cost" title={detail}>
                    -{fmtCompact(totalDeduct)}
                  </td>
                  <td className={`net ${row.net > 0 ? 'pos' : row.net < 0 ? 'neg' : ''}`} title={`净收益 ${fmtSigned(row.net)}`}>
                    {fmtCompactSigned(row.net)}
                  </td>
                  <td className={p.cumulative > 0 ? 'pos' : p.cumulative < 0 ? 'neg' : ''} title={`累计硬币 ${fmtSigned(p.cumulative)}`}>
                    {fmtCompactSigned(p.cumulative)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!compact ? (
        <>
          <details className="settle-detail-fold">
            <summary>查看逐项费用明细（入场费 / 个人线索 / 珍贵线索 / 提前竞拍）</summary>
            <ul>
              {game.players.map((p) => {
                const s = p.spend;
                return (
                  <li key={p.id}>
                    <b>{p.id === myId ? '你' : p.name}</b>：入场 {fmtMoney(s.entry)} + 个人线索 {fmtMoney(s.personalClue)} + 珍贵线索{' '}
                    {fmtMoney(s.preciousClue)}
                    {s.earlyBid > 0 ? ` + 提前竞拍 ${fmtMoney(s.earlyBid)}` : ''} · 结算后可用余额 <b>{fmtMoney(p.coins)}</b>
                  </li>
                );
              })}
            </ul>
          </details>
          <p className="settle-formula">
            净收益公式：获拍者 = 盲盒真实价值 − 成交价 − 各项费用；未获拍者 = 分红 − 各项费用（「成交+费用」= 成交价 + 全部已扣费用）。
          </p>
        </>
      ) : null}

      {challengeActive ? (
        <div className="ic-chal-result-bar" style={{ fontSize: 11, padding: '4px 8px', background: '#1c1e16', borderRadius: 8, border: '1px solid #4d5630' }}>
          {challengeResult?.status === 'submitting' ? (
            <span style={{ color: '#f3c64f' }}>正在提交服务端重放校验分数…</span>
          ) : challengeResult?.status === 'ok' ? (
            <span style={{ color: '#d9f34f' }}>
              服务端重放校验通过：本局净收益 {fmtSigned(challengeResult.net ?? 0)} · 历史最佳 {fmtSigned(challengeResult.bestNet ?? 0)} · 排名第 #{challengeResult.rank}
            </span>
          ) : challengeResult?.status === 'error' ? (
            <span style={{ color: '#ff9a80' }}>成绩未上榜：{challengeResult.error}</span>
          ) : (
            <span>成绩尚未提交</span>
          )}
        </div>
      ) : (
        <UnlockBanner ids={pendingUnlocks} />
      )}

      {challengeActive ? (
        <div className="ic-side-screen-settle-chal" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flex: 'none', flexWrap: 'nowrap' }}>
          <button type="button" className="btn btn-sm ic-pill-btn" onClick={() => void mpController.restartChallengeMatch()}>
            再次挑战
          </button>
          <button
            type="button"
            className="btn btn-sm ic-pill-btn lime"
            onClick={() => { if (challengeResult?.code) void mpController.openBoardModal(challengeResult.code); }}
          >
            查看排行榜 »
          </button>
        </div>
      ) : (
        <div className="phase-actions">
          <span className="phase-status">
            {game.mode === 'season'
              ? compact
                ? `赛季累计 ${fmtSigned(season.players[HUMAN_ID]?.cumulative ?? 0)}（${season.gamesPlayed}/${season.totalGames}）`
                : `赛季累计（你）：${fmtSigned(season.players[HUMAN_ID]?.cumulative ?? 0)} · 进度 ${season.gamesPlayed} / ${season.totalGames}`
              : game.mode === 'online'
                ? `联机独立钱包 · 本房间累计净收益 ${fmtSigned(myPlayer.cumulative)}（不影响单机赛季）`
                : '每日挑战结果已记入今日最佳（不影响赛季累计）'}
          </span>
          {compact ? (
            <button type="button" className="btn ic-pill-btn" onClick={() => openModal('settleDetail')}>
              收支明细
            </button>
          ) : null}
          <button type="button" className="btn btn-primary btn-lg" disabled={Boolean(onlineActive && onlineMeta && !onlineMeta.isHost)} onClick={() => proceed()}>
            {nextLabel}
          </button>
        </div>
      )}
    </section>
  );
}
