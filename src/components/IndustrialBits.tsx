import type { ReactNode } from 'react';
import type { ClueGrade, ClueKind } from '../engine/types';

/** 金币硬币图标（纯内联 SVG，零外链） */
export function CoinIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" className="ic-coin" aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="#d99b26" stroke="#fff0b8" strokeWidth="1.4" />
      <circle cx="10" cy="10" r="6.2" fill="#f6c853" stroke="#9a640c" strokeWidth="1" />
      <text x="10" y="13.2" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#6b4100">
        ¥
      </text>
    </svg>
  );
}


/** 弹窗标题栏用的几何线框图标（绝区零工业风，替代彩色 emoji） */
export type PanelIconName =
  | 'calendar'
  | 'settings'
  | 'book'
  | 'trophy'
  | 'save'
  | 'globe'
  | 'bolt'
  | 'radar'
  | 'upload'
  | 'clue'
  | 'mask'
  | 'search'
  | 'list'
  | 'chart'
  | 'alert'
  | 'grid'
  | 'check'
  | 'users'
  | 'smile';

const PANEL_ICON_BODY: Record<PanelIconName, ReactNode> = {
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" />
      <path d="M3 10h18M8 3v4M16 3v4M7 14h3M14 14h3M7 18h3M14 18h3" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3.4" />
      <path d="M12 2v3.2M12 18.8V22M2 12h3.2M18.8 12H22M4.9 4.9l2.3 2.3M16.8 16.8l2.3 2.3M19.1 4.9l-2.3 2.3M7.2 16.8l-2.3 2.3" />
    </>
  ),
  book: (
    <>
      <path d="M4 4h6.5A2.5 2.5 0 0 1 13 6.5V20a2 2 0 0 0-2-2H4zM20 4h-6.5A2.5 2.5 0 0 0 11 6.5V20a2 2 0 0 1 2-2h7z" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4a4 4 0 0 0 4 4M16 6h4a4 4 0 0 1-4 4M12 13v4M8 21h8M9 17h6v4H9z" />
    </>
  ),
  save: (
    <>
      <path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3.2 3.4 3.2 14.6 0 18M12 3c-3.2 3.4-3.2 14.6 0 18" />
    </>
  ),
  bolt: <path d="M13 2 5 14h6l-1 8 8-12h-6z" />,
  radar: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.6" />
      <path d="M12 12l6.4-6.4" />
    </>
  ),
  upload: <path d="M12 17V4M7 9l5-5 5 5M4 19h16" />,
  clue: <path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4" />,
  mask: (
    <>
      <path d="M3 6h18v5.5a6.5 6.5 0 0 1-6.5 6.5h-5A6.5 6.5 0 0 1 3 11.5z" />
      <path d="M7.8 11h.1M16.1 11h.1M9 15.2c2 1.3 4 1.3 6 0" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M16 16l5 5" />
    </>
  ),
  list: <path d="M4 6h16M4 12h16M4 18h16M4 6h.1M4 12h.1M4 18h.1" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-7" />,
  alert: <path d="M12 3 2 20h20zM12 9v5M12 17h.1" />,
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
    </>
  ),
  check: <path d="M4 12.5l5 5L20 6M4 20h16" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <circle cx="17.5" cy="9" r="2.4" />
      <path d="M17 14.2a4.8 4.8 0 0 1 4.5 5.8" />
    </>
  ),
  smile: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14c1.2 1.5 2.5 2.2 4 2.2s2.8-.7 4-2.2M8.5 9h.1M15.5 9h.1" />
    </>
  ),
};

export function PanelIcon({ name, size = 16 }: { name: PanelIconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {PANEL_ICON_BODY[name]}
    </svg>
  );
}

export function BackArrowIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 5 4 10l5 5" />
      <path d="M4.5 10H15a5 5 0 0 1 5 5v2" />
    </svg>
  );
}

export function LockIcon({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ display: 'inline', verticalAlign: '-1px', flexShrink: 0 }} aria-hidden="true">
      <path d="M12 2a5 5 0 0 0-5 5v3H5v12h14V10h-2V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z" />
    </svg>
  );
}

export function GavelIcon({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#f5efe8" aria-hidden="true">
      <path d="M13.8 3.2l6.9 6.9-2.1 2.1-1.1-1.1-3.1 3.1 5.7 5.7-1.8 1.8-5.7-5.7-3.1 3.1-1.1-1.1-2.1 2.1L3.3 16l6.9-6.9-1.1-1.1 2.1-2.1 2.6 2.6z" />
    </svg>
  );
}

export const CLUE_KIND_COLOR: Record<ClueKind, string> = {
  identity: '#f5b84b',
  quality: '#9fd0f5',
  footprint: '#7be08c',
  category: '#d58bff',
  itemValue: '#ffd45c',
  totalCells: '#8be0c9',
  avgCell: '#ff9f6e',
  batchFootprint: '#6fd38c',
  batchQuality: '#8cc7f7',
  comboScan: '#e5a6ff',
  qualityFootprint: '#ffb500',
  categoryFootprint: '#c98bff',
  categoryQuality: '#b79cff',
  topQualityInfo: '#ff6f61',
  maxSizeInfo: '#7ce3c3',
  topValueInfo: '#ffcf5c',
  rareCategory: '#f49ac1',
  maxQuality: '#ff8a75',
  qualityCells: '#7dd8b5',
  qualityCount: '#9ad0ff',
  categoryCount: '#b8d89a',
  qualityTotal: '#ffc857',
  categoryTotal: '#f0a868',
  qualityAvg: '#ffbe86',
  categoryAvg: '#d8a1ff',
  sizeAvgPrice: '#f6b26b',
  avgItemPrice: '#ffd27d',
};

const KIND_DESC: Record<ClueKind, string> = {
  identity: '1 件藏品的完整信息（名称/品质/类型/位置/价值）',
  itemValue: '1 件高价藏品的精确价值',
  quality: '1 件藏品的品质等级',
  category: '1 件藏品的类型（品类）',
  footprint: '1 件藏品的位置与宽×高轮廓',
  totalCells: '全仓测绘：所有藏品总占格数',
  avgCell: '全仓格价：所有藏品占格每格均价',
  batchFootprint: '一次显示多件藏品的轮廓位置',
  batchQuality: '一次显示多件藏品的品质等级',
  comboScan: '组合揭示品质 / 轮廓 / 类型中的多项',
  qualityFootprint: '显示某一品质全部藏品的轮廓',
  categoryFootprint: '显示某一品类全部藏品的轮廓',
  categoryQuality: '显示某一品类全部藏品的品质',
  topQualityInfo: '最高品质藏品的轮廓 / 占格 / 价值 / 完整信息',
  maxSizeInfo: '占格最多藏品的轮廓 / 品质 / 价值',
  topValueInfo: '价值最高藏品的轮廓或完整信息',
  rareCategory: '数量最少的品类中全部藏品的完整信息',
  maxQuality: '顶阶探测：本场藏品最高品质是什么',
  qualityCells: '某品质（颜色）藏品的总占格数',
  qualityCount: '某品质（颜色）藏品的总件数（可能为 0）',
  categoryCount: '某品类藏品的总数量',
  qualityTotal: '某品质（颜色）藏品的总价值',
  categoryTotal: '某品类藏品的总价值',
  qualityAvg: '某品质（颜色）藏品的平均单件价值',
  categoryAvg: '某品类藏品的平均单件价值',
  sizeAvgPrice: '恰好占 N 格藏品的平均单件价值',
  avgItemPrice: '全仓均价：所有藏品的平均单件价值',
};

export function clueKindDesc(kind: ClueKind): string {
  return KIND_DESC[kind];
}

/** 官方线索名录（供「玩法说明 → 线索名录」查阅；标题与预览模板与 blindbox.ts 实际生成池一致） */
export const CLUE_REFERENCE_GROUPS: { group: string; items: { title: string; stars: number; desc: string }[] }[] = [
  {
    group: '单品基础',
    items: [
      { title: '类型鉴别', stars: 3, desc: '显示 1 件藏品的类型（品类）。' },
      { title: '品质鉴别·一件', stars: 3, desc: '随机显示 1 件藏品的品质。' },
      { title: '轮廓扫描·一件', stars: 3, desc: '随机显示 1 件藏品的轮廓，并定位箱内位置。' },
      { title: '随机抽检·一件', stars: 5, desc: '随机显示 1 件藏品的完整信息（名称/品质/类型/位置/精确价值）。' },
      { title: '头筹估价', stars: 4, desc: '显示 1 件高价藏品（盒内价值前 3）的精确价值。' },
    ],
  },
  {
    group: '批量与复合',
    items: [
      { title: '轮廓扫描·三件 / 四象窥影 / 轮廓扫描·五件', stars: 3, desc: '随机显示 3 / 4 / 5 件藏品的轮廓位置。' },
      { title: '品质鉴别·三件 / 五件', stars: 3, desc: '随机显示 3 / 5 件藏品的品质。' },
      { title: '随机2件·品质和轮廓', stars: 4, desc: '随机显示 2 件藏品的品质与轮廓位置。' },
      { title: '随机1件·轮廓和类型', stars: 3, desc: '随机显示 1 件藏品的轮廓与品类。' },
      { title: '随机2件·品质和类型', stars: 3, desc: '随机显示 2 件藏品的品质与品类。' },
      { title: '随机2件·轮廓、品质和类型', stars: 5, desc: '随机显示 2 件藏品的轮廓、品质与品类三项属性。' },
    ],
  },
  {
    group: '条件筛选（显示该条件全部目标）',
    items: [
      { title: '翠光显形 / 蓝光显形', stars: 3, desc: '显示所有绿色（C）/ 蓝色（B）藏品的轮廓。' },
      { title: '紫色鉴影 / 金色鉴影 / 红色鉴影', stars: 4, desc: '显示所有紫色（A）/ 金色（S）/ 红色（Z）藏品的轮廓。' },
      { title: '专类鉴影', stars: 4, desc: '显示某一品类全部藏品的轮廓。' },
      { title: '品类探光·一类', stars: 4, desc: '随机选择 1 种品类，显示所选品类全部藏品的品质。' },
      { title: '顶阶寻踪 / 顶阶量尺 / 顶阶估价 / 顶阶现身', stars: 4, desc: '针对最高品质藏品分别给出：1 件轮廓 / 1 件占格数 / 1 件精确价值 / 1 件完整信息。' },
      { title: '巨物寻踪 / 巨物鉴品 / 巨物估价', stars: 4, desc: '针对占格最多的藏品给出：1 件轮廓 / 1 件品质 / 1 件精确价值。' },
      { title: '最高价值·轮廓 / 头筹现身', stars: 4, desc: '显示 1 件价值最高藏品的轮廓，或 1 件最高价值藏品的完整信息。' },
      { title: '稀类现身', stars: 5, desc: '显示藏品数量最少的品类中所有藏品的完整信息。' },
    ],
  },
  {
    group: '全仓与账簿统计（含 0 件排除推理）',
    items: [
      { title: '全仓测绘 / 全仓格价 / 全仓均价', stars: 4, desc: '分别给出总占格数、每格均价、平均单件价值；总占格 × 每格均价直接精算总价。' },
      { title: '顶阶探测', stars: 3, desc: '揭示本场藏品的最高品质（未出现的更高品质可排除）。' },
      { title: '绿色/蓝色/紫色/金色/红色测绘', stars: 3, desc: '揭示某颜色品质藏品的总占格数。' },
      { title: '品质清点（如紫色清点）', stars: 4, desc: '揭示某颜色品质藏品的总件数（可能为 0，0 件可排除全盒该品质）。' },
      { title: '专类清点', stars: 3, desc: '揭示某品类藏品的总数量（件数用于排除或锁定剩余归属）。' },
      { title: '品质总账（如金色总账）/ 专类总账', stars: 4, desc: '揭示某品质 / 某品类全部藏品的总价值。' },
      { title: '品质均价 / 专类均价', stars: 4, desc: '揭示某品质 / 某品类藏品的平均单件价值。' },
      { title: '定格估价·一格/两格/四格/六格', stars: 4, desc: '揭示占格恰好为 N 格的藏品的平均单件价值（仅抽取本盒存在的档位）。' },
    ],
  },
];

const GRADE_PIPS: Record<ClueGrade, number> = { common: 1, rare: 2, epic: 3 };

/** 绝区零式纹章方块：金属上边 + 发光符号圆章 + 品级星点 + BUY 水印 */
export function ClueEmblemTile({ kind, grade, hint }: { kind: ClueKind; grade: ClueGrade; hint?: string }) {
  const color = CLUE_KIND_COLOR[kind];
  const pips = GRADE_PIPS[grade] ?? 1;
  return (
    <div className="ic-clue-tile" style={{ ['--ic-clue-color' as string]: color }} aria-hidden="true">
      <div className="ic-clue-emblem">
        {kind === 'identity' || kind === 'rareCategory' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor" />
          </svg>
        ) : kind === 'quality' || kind === 'batchQuality' || kind === 'qualityFootprint' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M12 2.5 21 12l-9 9.5L3 12z" />
            <path d="M12 7.5 16.5 12 12 16.5 7.5 12z" fill="currentColor" />
          </svg>
        ) : kind === 'itemValue' || kind === 'avgCell' || kind === 'qualityTotal' || kind === 'categoryTotal' || kind === 'qualityAvg' || kind === 'categoryAvg' || kind === 'sizeAvgPrice' || kind === 'avgItemPrice' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8.5" />
            <text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="900" fill="currentColor" stroke="none">{kind === 'avgCell' || kind === 'sizeAvgPrice' ? '均' : '¥'}</text>
          </svg>
        ) : kind === 'topQualityInfo' || kind === 'topValueInfo' || kind === 'maxQuality' || kind === 'maxSizeInfo' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M3 18h18M4 16l-1-9 5.5 4L12 4l3.5 7L21 7l-1 9H4z" />
          </svg>
        ) : kind === 'category' || kind === 'categoryFootprint' || kind === 'categoryQuality' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M20 12l-8 8-9-9V3h8l9 9z" />
            <circle cx="7.5" cy="7.5" r="1.5" fill="currentColor" />
          </svg>
        ) : kind === 'comboScan' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M12 3l9 5-9 5-9-5 9-5z" />
            <path d="M3 12l9 5 9-5M3 16l9 5 9-5" />
          </svg>
        ) : kind === 'totalCells' || kind === 'qualityCells' || kind === 'qualityCount' || kind === 'categoryCount' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <rect x="3.5" y="3.5" width="7" height="7" />
            <rect x="13.5" y="3.5" width="7" height="7" />
            <rect x="3.5" y="13.5" width="7" height="7" />
            <rect x="13.5" y="13.5" width="7" height="7" />
          </svg>
        ) : kind === 'footprint' || kind === 'batchFootprint' || kind === 'qualityFootprint' || kind === 'categoryFootprint' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 3.5v17M3.5 12h17" />
            <circle cx="12" cy="12" r="3" fill="currentColor" />
          </svg>
        )}
      </div>
      <div className="ic-clue-pips">
        {Array.from({ length: 3 }, (_, i) => (
          <i key={i} className={i < pips ? 'on' : ''} />
        ))}
      </div>
      <div className="ic-clue-wm">{hint ?? 'BUY'}</div>
    </div>
  );
}
