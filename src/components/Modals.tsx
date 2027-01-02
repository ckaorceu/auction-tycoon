import { AnimatePresence } from 'framer-motion';
import {
  ACHIEVEMENT_DEFS,
  CATEGORY_NAME,
  CLUE_GRADE_LABEL,
  CLUE_KIND_LABEL,
  HUMAN_ID,
  VENUES,
} from '../engine/constants';
import { attrCount, deriveEffectiveKnowledge, estimateItemRange, estimateRange, hasBoxKnowledge, shrinkRatio } from '../engine/valuation';
import { footprintRangeLabel } from '../engine/clues';
import { catalogById } from '../data/catalogItems';
import type { Knowledge } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtMoney } from '../utils/format';
import { ModalShell } from './ModalShell';
import { BoxKnowledgeView } from './BoxKnowledgeView';
import { CLUE_REFERENCE_GROUPS } from './IndustrialBits';
import { CheckinModal } from './CheckinModal';
import { SaveManagerModal } from './SaveManagerModal';
import { SettingsModal } from './SettingsModal';
import { LogDetailModal, PlayersModal, SettleDetailModal, ValDetailModal } from './DetailModals';
import { CatalogModal } from './CatalogModal';
import { TasksModal } from './TasksModal';
import { AgentSelectModal } from './AgentSelectModal';
import { LeaderboardModal } from './LeaderboardModal';
import { DownloadModal } from './DownloadModal';


function close(): void {
  useGameStore.getState().closeModal();
}

/* ------------------------------ 线索记录 ------------------------------ */

function KnowledgeRows({ knowledge }: { knowledge: Knowledge }) {
  const game = useGameStore((s) => s.game);
  if (!game) return null;
  const myId = game.selfId ?? HUMAN_ID;
  const bk = game.boxKnowledge?.[myId];
  const earlyOwn = game.earlyBid.by === myId ? game.earlyBid.extraClue : null;
  const eff = deriveEffectiveKnowledge(game.box.items.length, knowledge, bk);
  const rows = game.box.items.filter((item) => {
    const k = eff[item.id];
    return k !== undefined && (attrCount(k) > 0 || k.exactPrice !== undefined);
  });
  const hasBk = hasBoxKnowledge(bk);
  if (rows.length === 0 && !hasBk && !earlyOwn) {
    return <p className="empty-note">你还没有掌握任何藏品线索。</p>;
  }
  return (
    <div className="record-knowledge">
      {earlyOwn ? (
        <div className="record-row record-row-box">
          <span className="record-id">抢拍附赠私线索</span>
          <span className="record-text-full">{earlyOwn.text}</span>
        </div>
      ) : null}
      <BoxKnowledgeView />
      {rows.length > 0 ? <div className="val-subhead">单品已知属性（{rows.length} 件）</div> : null}
      {rows.map((item) => {
        const k = eff[item.id]!;
        const est = estimateItemRange(game.venue, k);
        const cat = k.catalogId !== undefined ? catalogById(k.catalogId) : undefined;
        const nameText = cat ? cat.name : k.catalogId !== undefined ? item.name : null;
        return (
          <div className="record-row" key={item.id}>
            <span className="record-id">
              {item.id} 号{nameText ? ` · ${nameText}` : '藏品'}
            </span>
            <span className="record-attrs">
              {k.quality ? <span className={`attr-chip q-${k.quality}`}>品质 {k.quality}</span> : null}
              {k.category ? <span className="attr-chip">{CATEGORY_NAME[k.category]}</span> : null}
              {k.cells ? <span className="attr-chip">{footprintRangeLabel(k.cells)}（{k.w ?? item.w}×{k.h ?? item.h}）</span> : null}
              {!k.cells && k.size !== undefined ? <span className="attr-chip">占格 {k.size} 格</span> : null}
              {k.exactPrice !== undefined ? <span className="attr-chip q-S">精确价 {fmtMoney(k.exactPrice)}</span> : null}
            </span>
            {est ? (
              <span className="record-est">
                {est.lo === est.hi ? `精确价 ${fmtMoney(est.lo)}` : `${fmtMoney(est.lo)} – ${fmtMoney(est.hi)}`}
              </span>
            ) : (
              <span className="record-est is-pending">再集 1 项可出区间</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  personal: '个人购买',
  shared: '公共公示',
  precious: '珍贵竞得',
  early: '抢拍附赠',
  agent: '代理人技能',
  steal: '线索窃取',
};

function ClueRecordModal() {
  const game = useGameStore((s) => s.game);
  if (!game) return null;
  const myId = game.selfId ?? HUMAN_ID;
  const knowledge = game.knowledge[myId] ?? {};
  const est = game.estRange ?? estimateRange(game.venue, game.box.items.length, knowledge, game.boxKnowledge?.[myId]);
  const shrink = shrinkRatio(est, VENUES[game.venue].refRange);
  const timeline = game.log.filter((l) => l.kind === 'clue' || l.kind === 'early');
  const journal = game.clueJournal?.[myId] ?? [];
  return (
    <ModalShell title="线索记录" icon="clue" onClose={close} wide>
      <section className="record-section">
        <h3>我的线索档案</h3>
        <div className="record-est-summary">
          <span>当前参考估值：<b>{est.lo === est.hi ? fmtMoney(est.lo) : `${fmtMoney(est.lo)} – ${fmtMoney(est.hi)}`}</b></span>
          <span>已收缩 <b>{Math.round(shrink * 100)}%</b></span>
        </div>
          <p className="record-note">
            单品集齐「品质 / 品类 / 占格或轮廓」任意两项可得估价区间；「全仓格价 + 全仓测绘」直接精算总价；「全仓均价 × 件数」、「件数恰好为 1 的品质 + 品质总账」等官方账簿组合也能交叉锁定真实价值。
          </p>
        <KnowledgeRows knowledge={knowledge} />
      </section>
      <section className="record-section">
        <h3>我已获得的线索原文（共 {journal.length} 条）</h3>
        <p className="record-note">按获得顺序完整保留每条线索的原始结论文本；只在你自己的设备/会话可见，联机不会下发给其他玩家。</p>
        {journal.length === 0 ? (
          <p className="empty-note">还没有获得过线索。</p>
        ) : (
          <div className="clue-journal-list">
            {[...journal].reverse().map((entry) => (
              <article key={entry.factId} className={`clue-journal-item is-${entry.source}`}>
                <div className="clue-journal-head">
                  <span className={`source-tag src-${entry.source}`}>{SOURCE_LABEL[entry.source]}</span>
                  <span className="journal-round">R{entry.round}</span>
                  <b>{entry.title ?? CLUE_KIND_LABEL[entry.kind] ?? '线索'}</b>
                  {entry.stars ? <span className="clue-stars">★{entry.stars}</span> : null}
                </div>
                <p className="clue-journal-text">{entry.text}</p>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="record-section">
        <h3>线索大事记</h3>
        <p className="record-note">下方为对局内公开与本人线索动态日志（完整已购正文以上方「我已获得的线索原文」与「我的线索档案」为准）。</p>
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
    <ModalShell title={`成就陈列室 · ${unlockedCount} / ${ACHIEVEMENT_DEFS.length}`} icon="trophy" onClose={close} wide>
      <div className="achievement-grid">
        {ACHIEVEMENT_DEFS.map((def, index) => {
          const ts = achievements[def.id];
          const unlocked = ts !== undefined;
          return (
            <div key={def.id} className={`achievement-card${unlocked ? ' is-unlocked' : ''}`}>
              <span className="achievement-medal" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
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
    <ModalShell title="玩法说明" icon="book" onClose={close} wide>
      <details className="ic-quickstart">
        <summary>新手 3 步速览（第一次玩先看这里）</summary>
        <ol>
          <li><b>看估值</b>：顶栏与中央铭牌的「参考估值」随线索只缩不扩，收缩率越高越接近真实总价。</li>
          <li><b>找编号</b>：未定位藏品的编号牌停在箱下「待定位」栏；买到轮廓线索后才在箱内真实位置展开。</li>
          <li><b>拍与卖</b>：线索最多 4 回合，第 2 回合起可付费抢拍；最终拍卖每人最多 5 次出价，「最低出价」直接提交，成交价高于盲盒价值的超出部分由未获拍者平分。</li>
        </ol>
      </details>
      <div className="rules">
        <section>
          <h3>核心循环</h3>
          <p>
            赛季为周赛制：每周一 00:00（本地时间）结算上一周并按累计硬币排名，同时开启新一周赛季，一周内对局数不限。每局 4 名竞拍者（你 + 3 名 AI），初始竞拍硬币 300 万。赛季常驻 4 位性格 AI 组成对手池，每局按均衡轮换上场 3 位（因此大厅赛季排名为「你 + 4 位 AI」共 5 人，各人出场局数按实际参赛计）。选择场次（大众场 / 新贵场 / 富豪场）入场后，依次经历：
            入场匹配 → 最多 4 回合线索收集（个人线索选购 → 共享线索公示 → 珍贵线索拍卖）→ 最终拍卖 → 盲盒揭晓 → 收益结算。赛季结束时按累计硬币排名。
          </p>
        </section>
        <section>
          <h3>盲盒与估值</h3>
          <p>
            每个盲盒是 7 列 × 6 行（42 格）的格子箱，内部摆放图鉴中的具体物资（7×6 网格内不重叠），每件按真实「宽×高」占格（从 1×1 到 4×3 不等），并有自己的名称、品类（战术装备 / 工业物资 / 收藏纪念 / 日用服饰 / 珠宝饰品 / 音像文件）、品质（C / B / A / S / Z，Z 级最珍稀）与图鉴标准价值。
            盲盒真实价值 = 全部藏品图鉴标价之和。因为同品质不同物资标价差距很大（尤其 Z 级），多拿线索锁定具体物件比只看品质更关键。
          </p>
          <p>线索池对齐绝区零 3.4「拍卖大亨」官方 BidKing_Clue 线索族（官方颜色对应：绿色=C、蓝色=B、紫色=A、金色=S、红色=Z），共 27 类线索类型、逾百条真实线索事实，全部线索均为真实信息：</p>
          <ul>
            <li><b>单品基础</b>：类型鉴别（品类）、品质鉴别（品质）、轮廓扫描（真实行列与宽×高轮廓，展开箱内编号卡）、完整线索（完整名称/品质/品类/位置/精确价）、头筹估价（高价藏品精确价值）。</li>
            <li><b>全仓测绘与格价</b>：全仓测绘（所有藏品总占格数）、全仓格价（所有藏品占格每格的均价；与全仓测绘同得即按 均价×总格数 精算真实总价）、全仓均价（所有藏品的平均单件价值）。</li>
            <li><b>批量与复合</b>：轮廓扫描·N件 / 四象窥影（随机 3~5 件轮廓）、品质鉴别·三件/五件、复合鉴别（随机 1~2 件的品质和轮廓 / 轮廓和类型 / 品质和类型 / 轮廓、品质和类型）。</li>
            <li><b>条件筛选</b>：品质鉴影（翠光显形/蓝光显形/紫色鉴影/金色鉴影/红色鉴影，显示该颜色全部轮廓）、专类鉴影（某品类全部轮廓）、品类探光·一类（某品类全部品质）、顶阶寻踪/量尺/估价/现身（最高品质藏品线索）、巨物寻踪/鉴品/估价（占格最多藏品线索）、最高价值·轮廓与头筹现身、稀类现身（数量最少的品类全部完整信息）。</li>
            <li><b>账簿与统计</b>：顶阶探测（本场最高品质）、品质测绘（某颜色总占格）、品质清点（某颜色件数，可能是 0）、专类清点、品质总账（某颜色总价值）、专类总账、品质均价、专类均价、定格估价（恰好 1/2/4/6 格藏品的平均单件价值）。</li>
            <li><b>交叉精算</b>：买前卡片展示官方线索名与星级、带 <code>?</code> 的预览说明（不泄露目标编号）；买下后写入「线索记录」并参与估值区间计算。若某品质件数为 1 且其品质总账已知，该唯一藏品的精确价值即被锁定。</li>
          </ul>
          <details className="clue-catalog-details">
            <summary>查阅完整官方线索名录（标题 · 星级 · 含义）</summary>
            <div className="clue-ref-groups">
              {CLUE_REFERENCE_GROUPS.map((g) => (
                <div key={g.group} className="clue-ref-group">
                  <h4>{g.group}</h4>
                  <div className="clue-ref-list">
                    {g.items.map((it) => (
                      <div key={it.title} className="clue-ref-item">
                        <b>{it.title}<span className="clue-stars"> ★{it.stars}</span></b>
                        <span>{it.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
          <p>物资名称、图鉴价值与图标参考绝区零「拍卖大亨」公开资料整理，图像与文本版权归游戏权利方（© HoYoverse）；本作为非官方粉丝向参考实现，未获官方授权。</p>
        </section>
        <section>
          <h3>线索收集（每回合三阶段）</h3>
          <ul>
            <li>个人线索选购（限时 45 秒）：每回合 3 条候选，每人限购 1 条；买下前可见品级与类型，内容仅购买者本人可见（其他竞拍者只能看到你购入线索的品级）。买下后停留在本阶段看清正文，点「继续」或倒计时结束推进；联机全员点「继续」可提前结束。已购买 / 已公示的线索不会再次出现。</li>
            <li>共享线索公示（限时 25 秒）：免费展示 1 条线索，全场四人都能学到；可点「继续」提前结束，或倒计时结束自动进入下一阶段。</li>
            <li>珍贵线索拍卖（固定 40 秒）：同时 3 条线索，所有人可见品级与类型、具体内容仅竞得者可见。每人同一时间只能对 1 条线索保持有效报价，领先期间不能切换，被顶掉后可立即重选。出价不顺延总倒计时；倒计时结束按当前最高报价成交，或在全部标的锁定且全场无人能再出价时提前成交。竞得的具体信息会自动写入「线索记录 / 估值明细」与箱内编号块。</li>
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
            <li><b>自由竞价（不按座位轮流）</b>：30 秒倒计时内，除当前领先者、已退出者、次数耗尽或余额不足者外，任何人都可以随时出价；右侧 1st~4th 实时报价榜按每人最高有效出价排序。领先者不能对自己加价，被反超后可立即再次出价。</li>
            <li>可用 -50万 / +50万 / +200万 加减档按钮调整输入框报价后点「确认出价」提交；「最低出价」按钮（或空格键）直接按当前最小合法加价额提交出价。</li>
            <li>出价不延长 30 秒总倒计时；倒计时结束时最高有效报价者拍得盲盒，无人有效出价则流拍。「退出本场」表示主动放弃后续出价机会，不再参与出价（若成交价超出身价仍按规则获得分红）；仅当除领先者外全场再无任何人有能力出价时才提前锁定结果。</li>
          </ul>
        </section>
        <section>
          <h3>结算与分红</h3>
          <ul>
            <li>获拍者净收益 = 盲盒真实价值 − 成交价 − 入场费 − 个人线索费 − 珍贵线索费 − 提前竞拍费。</li>
            <li>成交价高于盲盒真实价值时，超出部分由另外 3 名未获拍玩家均分（获拍者不返还）。</li>
            <li>未获拍玩家净收益 = 均分分红 − 入场费 − 线索费 − 提前竞拍费（若有）；流拍时所有人只承担入场费与已花费用。</li>
            <li>各项费用从可用硬币中实时扣付：入场费在入场时扣除，个人线索在购买时扣除，提前竞拍费与珍贵线索在成交/发起时扣除，成交价在获拍后支付。结算时获拍者入账「盲盒价值 − 成交价」、未获拍者入账分红，因此「结算后可用余额 = 入场初始余额 + 本局净收益」精确成立。</li>
            <li>可用余额 = 300 万 + 累计硬币（玩家低于 150 万时补足至 150 万；AI 享有场次保底资金 = 300 万 + 该场次解锁所需累计）。累计硬币为赛季排名依据。</li>
          </ul>
        </section>
        <section>
          <h3>解锁与每日挑战</h3>
          <ul>
            <li>大众场默认开放；新贵场需赛季累计硬币 ≥ 50 万；富豪场需赛季累计硬币 ≥ 150 万，且本赛季完成 2 局新贵场。</li>
            <li>累计硬币与场次统计每周一随新赛季重置，解锁进度同步重置；AI 在各场次享有保底资金（新贵场 350 万 / 富豪场 450 万），与刚解锁该场次的玩家起跑线一致。</li>
            <li>硬币累积排行榜：大厅「排行榜」可查看本赛季累计硬币实时榜（你 + 4 位 AI）与跨赛季历史总榜；每周一赛季结算时把整季累计硬币累加进历史总榜（含夺冠次数），重置存档时清空。</li>
            <li>每日挑战使用日期字符串生成种子：同一天内盲盒与 AI 初始行为完全可复现，单局结算，不影响赛季累计。</li>
          </ul>
        </section>
        <section>
          <h3>藏品图鉴 · 拍卖任务 · 代理人授权</h3>
          <ul>
            <li><b>藏品图鉴</b>：单机赛季与每日挑战的盲盒在「揭晓」时自动收录全箱藏品（首次收录计入收集率，重复出现只累加次数；联机房间与轻联机挑战不计入单机图鉴）。大厅顶栏「图鉴」可查阅全部官方藏品，按品质（C/B/A/S/Z）、品类、收录状态筛选与搜索名称，并展示图鉴平均价值与各品质收录进度；图鉴跨赛季保留，仅重置存档时清空。</li>
            <li><b>每日拍卖任务</b>：每日 0 点刷新 4 项任务——完成 1 局（2 万）、单局购入 2 条线索（1.5 万）、最终拍卖出价 2 次（1.5 万）、拍得 1 个盲盒（3 万）。每局结算时自动写入进度，完成后在大厅顶栏「任务」领取，奖励直接计入赛季累计硬币；对局进行中需等结算后领取。</li>
            <li><b>代理人授权</b>：在大厅顶栏「代理」选择一位代理人，仅下一局起在<b>单机赛季</b>生效，可随时更换。12 位官方竞拍人各有专属技能：<b>挽昼</b>（个人线索只出 4★+）· <b>卡芙卡</b>（回合 1 知 Z 级数量）· <b>佩洛伊斯</b>（每局 3 次免费线索）· <b>叶瞬光</b>（回合 1/2/3 各随机开一个不重复品类的轮廓与品质）· <b>星见雅</b>（回合 1/2/3 依次显示全部 C/B/A 级轮廓与品质）· <b>蕾米埃尔</b>（回合 4 显示全部藏品品质）· <b>妮可</b>（回合 1/2 各随机开一个品类的品质与品类，回合 4 显示所有品质已知藏品的轮廓）· <b>菲欧妮</b>（回合 1 个人线索可买 2 条；回合 2–4 成功抢拍额外 +2 条线索）· <b>赛维里安</b>（每拍得 1 条珍贵线索，额外揭示 2 件藏品完整信息）· <b>薇薇安</b>（回合 2、3 个人选购结束后各从对手处随机窃取 1 条非公共线索）· <b>南宫羽</b>（回合 1 显示珠宝饰品与收藏纪念全部轮廓）· <b>艾莲</b>（分 4 回合揭示收藏纪念类的总数 / 轮廓 / 品质品类 / 1/3 完整信息）。每日挑战、联机房间与轻联机挑战统一使用标准规则。</li>
            <li><b>快捷表情</b>：对局顶栏笑脸按钮可发送 6 条快捷喊话，气泡约 2 秒自动消失；AI 对手偶尔会回应，仅本地界面显示、不影响规则与倒计时。</li>
          </ul>
        </section>
        <section>
          <h3>快捷键</h3>
          <p>
            <kbd>空格</kbd> 最低加价 · <kbd>Enter</kbd> 确认出价 · <kbd>P</kbd> 本轮不出价 · <kbd>C</kbd> 线索记录 · <kbd>Esc</kbd> 关闭弹窗。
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
    <ModalShell title="重置存档" icon="alert" onClose={close}>
      <p className="confirm-text">
        重置后将清空：当前赛季的进度与累计硬币、历史最高累计硬币、已解锁成就、每日签到记录、每日挑战记录与进行中的对局。此操作不可撤销。
      </p>
      <p className="confirm-text is-dim">音效与减少动效设置会被保留；手动存档位（槽位 1~3）中的备份不受影响，可随时通过「存档管理」恢复。</p>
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
      {modal === 'checkin' && <CheckinModal key="checkin" />}
      {modal === 'saves' && <SaveManagerModal key="saves" />}
      {modal === 'settings' && <SettingsModal key="settings" />}
      {modal === 'valDetail' && <ValDetailModal key="valDetail" />}
      {modal === 'logDetail' && <LogDetailModal key="logDetail" />}
      {modal === 'settleDetail' && <SettleDetailModal key="settleDetail" />}
      {modal === 'players' && <PlayersModal key="players" />}
      {modal === 'catalog' && <CatalogModal key="catalog" />}
      {modal === 'tasks' && <TasksModal key="tasks" />}
      {modal === 'agents' && <AgentSelectModal key="agents" />}
      {modal === 'leaderboard' && <LeaderboardModal key="leaderboard" />}
      {modal === 'download' && <DownloadModal key="download" />}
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
