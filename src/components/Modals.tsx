import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';
import {
  ACHIEVEMENT_DEFS,
  CATEGORY_NAME,
  CLUE_GRADE_LABEL,
  CLUE_KIND_LABEL,
  HUMAN_ID,
} from '../engine/constants';
import { estimateItemRange } from '../engine/valuation';
import type { Knowledge } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';

interface ModalShellProps {
  title: string;
  icon?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

function ModalShell({ title, icon, onClose, children, wide = false }: ModalShellProps) {
  return (
    <motion.div
      className="modal-backdrop"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <motion.div
        className={`modal-card${wide ? ' is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
      >
        <header className="modal-head">
          <h2>
            {icon ? <span className="modal-icon">{icon}</span> : null}
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭弹窗">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </motion.div>
    </motion.div>
  );
}

function close(): void {
  useGameStore.getState().closeModal();
}

/* ------------------------------ 线索记录 ------------------------------ */

function KnowledgeRows({ knowledge }: { knowledge: Knowledge }) {
  const game = useGameStore((s) => s.game);
  if (!game) return null;
  const rows = game.box.items.filter((item) => knowledge[item.id] !== undefined);
  if (rows.length === 0) {
    return <p className="empty-note">你还没有掌握任何藏品线索。</p>;
  }
  return (
    <div className="record-knowledge">
      {rows.map((item) => {
        const k = knowledge[item.id];
        const est = estimateItemRange(game.venue, k);
        return (
          <div className="record-row" key={item.id}>
            <span className="record-id">{item.id} 号藏品</span>
            <span className="record-attrs">
              {k?.quality ? <span className={`attr-chip q-${k.quality}`}>品质 {k.quality}</span> : null}
              {k?.category ? <span className="attr-chip">{CATEGORY_NAME[k.category]}</span> : null}
              {k?.cells ? <span className="attr-chip">轮廓 {k.size} 格</span> : null}
            </span>
            {est ? (
              <span className="record-est">
                {fmtMoney(est.lo)} – {fmtMoney(est.hi)}
              </span>
            ) : (
              <span className="record-est is-pending">再集 1 项可估价</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ClueRecordModal() {
  const game = useGameStore((s) => s.game);
  if (!game) return null;
  const knowledge = game.knowledge[HUMAN_ID] ?? {};
  const timeline = game.log.filter((l) => l.kind === 'clue' || l.kind === 'early');
  return (
    <ModalShell title="线索记录" icon="📜" onClose={close} wide>
      <section className="record-section">
        <h3>我的线索档案</h3>
        <p className="record-note">
          任意一件藏品集齐「品质 + 品类 / 轮廓」中任意两项，即可获得该藏品的估价区间。当前估值区间已实时反映在「估值罗盘」。
        </p>
        <KnowledgeRows knowledge={knowledge} />
      </section>
      <section className="record-section">
        <h3>线索大事记</h3>
        <p className="record-note">只记录公开可见的线索动态：购买品级、共享线索内容、珍贵线索归属与提前竞拍。</p>
        <div className="record-timeline">
          {timeline.length === 0 ? (
            <p className="empty-note">尚无线索动态。</p>
          ) : (
            timeline
              .slice()
              .reverse()
              .map((entry) => (
                <div key={entry.id} className={`log-line log-${entry.kind}`}>
                  <span className="log-round">{entry.round ? `R${entry.round}` : '·'}</span>
                  <span>{entry.text}</span>
                </div>
              ))
          )}
        </div>
      </section>
    </ModalShell>
  );
}

/* ------------------------------ 成就 ------------------------------ */

function AchievementsModal() {
  const achievements = useGameStore((s) => s.achievements);
  const unlockedCount = ACHIEVEMENT_DEFS.filter((a) => achievements[a.id] !== undefined).length;
  return (
    <ModalShell title={`成就陈列室 · ${unlockedCount} / ${ACHIEVEMENT_DEFS.length}`} icon="🏆" onClose={close} wide>
      <div className="achievement-grid">
        {ACHIEVEMENT_DEFS.map((def) => {
          const ts = achievements[def.id];
          const unlocked = ts !== undefined;
          return (
            <div key={def.id} className={`achievement-card${unlocked ? ' is-unlocked' : ''}`}>
              <span className="achievement-medal" aria-hidden="true">
                {def.icon}
              </span>
              <div className="achievement-main">
                <b>{def.name}</b>
                <span>{def.desc}</span>
                <small>
                  {unlocked
                    ? `已于 ${new Date(ts).toLocaleDateString('zh-CN')} 解锁`
                    : '未解锁'}
                </small>
              </div>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}

/* ------------------------------ 规则 ------------------------------ */

function RulesModal() {
  return (
    <ModalShell title="玩法说明" icon="📖" onClose={close} wide>
      <div className="rules">
        <section>
          <h3>核心循环</h3>
          <p>
            1 个赛季 = 8 局，每局 4 名竞拍者（你 + 3 名 AI），初始竞拍硬币 300 万。选择场次（大众场 / 新贵场 / 富豪场）入场后，依次经历：
            入场匹配 → 最多 4 回合线索收集（个人线索选购 → 共享线索公示 → 珍贵线索拍卖）→ 最终拍卖 → 盲盒揭晓 → 收益结算。八局后按累计硬币排名。
          </p>
        </section>
        <section>
          <h3>盲盒与估值</h3>
          <p>
            每个盲盒是 4×3 网格，盒内 6~9 件藏品（占 1 / 2 / 4 格），每件藏品有品类（油画、瓷器、珠宝、古籍、数字艺术）、品质（B / A / Z / S）与隐藏真值。
            盲盒真实价值 = 全部藏品价值之和，开局只知道场次参考估值区间。线索会硬约束估值：已知信息越多，「当前估值区间」越窄；任意一件藏品集齐任意两项属性即可获得该藏品的估价区间。
          </p>
          <ul>
            <li>品类线索（寻常）：揭示某号藏品的品类。</li>
            <li>轮廓线索（稀有）：揭示某号藏品占据的格子与形状。</li>
            <li>品质线索（珍稀）：揭示某号藏品的品质——对估值影响最大。</li>
          </ul>
        </section>
        <section>
          <h3>线索收集（每回合三阶段）</h3>
          <ul>
            <li>个人线索选购：每回合 3 条候选，每人限购 1 条；买下前只可见品级与类型，内容仅购买者可见。已购买 / 已公示的线索不会再次出现。</li>
            <li>共享线索公示：免费展示 1 条线索，全场四人都能学到。</li>
            <li>珍贵线索拍卖：每回合 3 条线索，所有人可见品级与类型、内容仅拍得者可见。每人同一时间只能对 1 条线索保持有效报价，领先期间不能切换；被超过后可重新选择；结束竞价时各线索由当前领先者按报价成交。</li>
          </ul>
        </section>
        <section>
          <h3>提前竞拍</h3>
          <ul>
            <li>第 2 回合共享线索公示阶段起可发起，费用随回合递减（新贵场：30 万 → 20 万 → 10 万；各场次按比例缩放）。</li>
            <li>每局最多成功发起 1 次：首位发起者立即付费并锁定功能，其他玩家（含 AI）不能再发起。</li>
            <li>发起者额外获得 1 条私人线索，并自动以起拍价参与最终竞拍（消耗 1 次出价机会）；仍需与其他玩家竞争，不保证获得盲盒。</li>
            <li>提前竞拍生效后，当前阶段收尾即直接进入最终拍卖，跳过后续线索回合。</li>
            <li>同一公示阶段玩家先决策；玩家选择不抢拍后，三名 AI 依次按各自线索、性格与种子随机数判断是否抢拍。</li>
          </ul>
        </section>
        <section>
          <h3>最终拍卖</h3>
          <ul>
            <li>起拍价 = 公开估值区间下限 × 60%（取整到 1 万）。阶梯加价：当前价低于 100 万 +5 万；低于 300 万 +10 万；低于 500 万 +20 万；否则 +30 万。</li>
            <li>每人每局 5 次出价机会，每次有效出价消耗 1 次；出价必须不低于最低应价且不超过可用硬币余额。</li>
            <li>按座位顺序轮流决定出价或放弃；放弃本轮后竞拍继续，再次轮到你且机会未用完仍可出价。全场连续放弃满一圈（无人再加价）即落槌；无人出价则流拍。AI 不会只加「最小一口」，而是按自己的心理空间跳跃出价，价格逼近其上限时会直接顶到上限。</li>
            <li>玩家回合有 20 秒倒计时，超时视为放弃本轮。</li>
          </ul>
        </section>
        <section>
          <h3>结算与分红</h3>
          <ul>
            <li>获拍者净收益 = 盲盒真实价值 − 成交价 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费。</li>
            <li>成交价高于盲盒真实价值时，超出部分由另外 3 名未获拍玩家均分（获拍者不返还）。</li>
            <li>未获拍玩家净收益 = 均分分红 − 入场费 − 线索费 − 提前竞拍费（若有）；流拍时所有人只承担入场费与已花费用。</li>
            <li>成交价与各项费用（入场费、线索费、提前竞拍费）不在竞价途中扣除，而是在结算时按净收益公式一次性入账；因此竞价期间的「可用余额」始终保持为入场时的余额。</li>
            <li>可用余额 = 300 万 + 累计硬币（玩家低于 150 万时补足至 150 万；AI 享有场次保底资金 = 300 万 + 该场次解锁所需累计）。累计硬币为赛季排名依据。</li>
          </ul>
        </section>
        <section>
          <h3>解锁与每日挑战</h3>
          <ul>
            <li>大众场默认开放；新贵场需累计硬币 ≥ 100 万；富豪场需累计硬币 ≥ 300 万且完成 3 局新贵场。</li>
            <li>每日挑战使用日期字符串生成种子：同一天内盲盒与 AI 初始行为完全可复现，单局结算，不影响赛季累计。</li>
          </ul>
        </section>
        <section>
          <h3>快捷键</h3>
          <p>
            <kbd>空格</kbd> 最低加价 · <kbd>Enter</kbd> 确认出价 · <kbd>P</kbd> 放弃 · <kbd>C</kbd> 线索记录 · <kbd>Esc</kbd> 关闭弹窗。
            音效与减少动效可在设置或大厅底部开关；所有动画都不阻塞状态流转。
          </p>
        </section>
      </div>
    </ModalShell>
  );
}

/* ------------------------------ 重置确认 ------------------------------ */

function ConfirmResetModal() {
  const resetSave = useGameStore((s) => s.resetSave);
  return (
    <ModalShell title="重置存档" icon="⚠️" onClose={close}>
      <p className="confirm-text">
        重置后将清空：当前赛季的进度与累计硬币、历史最高累计硬币、已解锁成就、每日挑战记录与进行中的对局。此操作不可撤销。
      </p>
      <p className="confirm-text is-dim">音效与减少动效设置会被保留。</p>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            resetSave();
          }}
        >
          确认重置
        </button>
      </div>
    </ModalShell>
  );
}

export function Modals() {
  const modal = useGameStore((s) => s.modal);
  return (
    <AnimatePresence>
      {modal === 'clues' && <ClueRecordModal key="clues" />}
      {modal === 'achievements' && <AchievementsModal key="achievements" />}
      {modal === 'rules' && <RulesModal key="rules" />}
      {modal === 'confirmReset' && <ConfirmResetModal key="confirmReset" />}
    </AnimatePresence>
  );
}

/** 供其它组件复用的小标签（保持导出以避免循环依赖） */
export function ClueTag({ kind, grade }: { kind: 'category' | 'quality' | 'footprint'; grade: 'common' | 'rare' | 'epic' }) {
  return (
    <span className="clue-tag">
      【{CLUE_GRADE_LABEL[grade]}·{CLUE_KIND_LABEL[kind]}】
    </span>
  );
}
