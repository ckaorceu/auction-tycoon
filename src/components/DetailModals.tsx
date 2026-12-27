import { HUMAN_ID } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { fmtMoney, fmtSigned } from '../utils/format';
import { ModalShell } from './ModalShell';
import { PlayersPanel } from './PlayersPanel';
import { ValItemsList } from './ValItemsList';

/** 左侧头像轨「···」打开的竞拍席完整详情弹窗 */
export function PlayersModal() {
  return (
    <ModalShell title="竞拍席 · 各方资产与出价状态" icon="mask" onClose={close} wide>
      <PlayersPanel forceFull />
    </ModalShell>
  );
}

function close(): void {
  useGameStore.getState().closeModal();
}

/** 单品估值明细弹窗（横屏主界面只保留估值区间摘要，明细与全仓账簿情报收纳到这里） */
export function ValDetailModal() {
  return (
    <ModalShell title="各藏品估价与全仓账簿明细" icon="search" onClose={close} wide>
      <ValItemsList />
    </ModalShell>
  );
}

/** 完整竞价日志弹窗（横屏右侧日志框只固定显示最新几条，点放大按钮在此查看全部历史） */
export function LogDetailModal() {
  const game = useGameStore((s) => s.game);
  const log = game?.log ?? [];
  return (
    <ModalShell title={`竞价日志（共 ${log.length} 条）`} icon="list" onClose={close} wide>
      <div className="log-list log-list-modal" role="log">
        {log.map((entry) => (
          <div key={entry.id} className={`log-line log-${entry.kind}`}>
            <span className="log-round">{entry.round ? `R${entry.round}` : '·'}</span>
            <span className="log-text">{entry.text}</span>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

/** 结算逐项精确收支明细与公式弹窗 */
export function SettleDetailModal() {
  const game = useGameStore((s) => s.game);
  if (!game || !game.settlement) return null;
  const res = game.settlement;
  const myId = game.selfId ?? HUMAN_ID;
  return (
    <ModalShell title="本局收支逐项明细" icon="chart" onClose={close} wide>
      <div className="table-wrap settle-full-wrap">
        <table className="settle-table settle-table-full">
          <thead>
            <tr>
              <th>玩家</th>
              <th>入场费</th>
              <th>个人线索</th>
              <th>珍贵线索</th>
              <th>提前竞拍</th>
              <th>成交价</th>
              <th>盲盒价值</th>
              <th>分红</th>
              <th>净收益</th>
            </tr>
          </thead>
          <tbody>
            {game.players.map((p) => {
              const row = res.rows.find((r) => r.playerId === p.id);
              if (!row) return null;
              return (
                <tr key={p.id} className={p.id === myId ? 'is-you' : ''}>
                  <td>{p.id === myId ? '你' : p.name}</td>
                  <td className="is-cost">-{fmtMoney(row.entryFee)}</td>
                  <td className="is-cost">-{fmtMoney(row.personalClue)}</td>
                  <td className="is-cost">-{fmtMoney(row.preciousClue)}</td>
                  <td className="is-cost">-{fmtMoney(row.earlyBidFee)}</td>
                  <td className="is-cost">-{fmtMoney(row.pricePaid)}</td>
                  <td className="is-gain">{row.boxValue > 0 ? `+${fmtMoney(row.boxValue)}` : '—'}</td>
                  <td className="is-gain">{row.dividend > 0 ? `+${fmtMoney(row.dividend)}` : '—'}</td>
                  <td className={`net ${row.net > 0 ? 'pos' : row.net < 0 ? 'neg' : ''}`}>{fmtSigned(row.net)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="checkin-rules" style={{ marginTop: 10 }}>
        <li>获拍者净收益 = 盲盒真实价值 − 成交价 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费。</li>
        <li>未获拍者净收益 = 均分分红 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费；流拍无成交价与分红。</li>
        <li>钱包对账：入场费、线索费、提前竞拍费已实时从可用硬币扣除，结算再入账「盲盒价值 − 成交价」（获拍者）或分红（未获拍者），因此结算后可用余额 = 本局开始可用余额 + 本局净收益。</li>
      </ul>
    </ModalShell>
  );
}
