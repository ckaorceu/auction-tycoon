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

const GRADE_PIPS: Record<ClueGrade, number> = { common: 1, rare: 2, epic: 3 };

/** 绝区零式纹章方块：金属上边 + 发光符号圆章 + 品级星点 + BUY 水印 */
export function ClueEmblemTile({ kind, grade, hint }: { kind: ClueKind; grade: ClueGrade; hint?: string }) {
  const color = CLUE_KIND_COLOR[kind];
  const pips = GRADE_PIPS[grade] ?? 1;
  return (
    <div className="ic-clue-tile" style={{ ['--ic-clue-color' as string]: color }} aria-hidden="true">
      <div className="ic-clue-emblem">
        {kind === 'identity' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor" />
          </svg>
        ) : kind === 'quality' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M12 2.5 21 12l-9 9.5L3 12z" />
            <path d="M12 7.5 16.5 12 12 16.5 7.5 12z" fill="currentColor" />
          </svg>
        ) : kind === 'itemValue' || kind === 'avgCell' || kind === 'qualityTotal' || kind === 'categoryTotal' || kind === 'qualityAvg' || kind === 'categoryAvg' || kind === 'sizeAvgPrice' || kind === 'avgItemPrice' ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8.5" />
            <text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="900" fill="currentColor" stroke="none">{kind === 'avgCell' || kind === 'sizeAvgPrice' ? '均' : '¥'}</text>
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
