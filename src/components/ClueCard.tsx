import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL } from '../engine/constants';
import type { ClueGrade, ClueKind } from '../engine/types';
import { useGameStore } from '../store/gameStore';

export function GradeChip({ grade, small = false }: { grade: ClueGrade; small?: boolean }) {
  return <span className={`grade-chip grade-${grade}${small ? ' is-sm' : ''}`}>{CLUE_GRADE_LABEL[grade]}</span>;
}

const KIND_GLYPH: Record<ClueKind, string> = {
  category: '类',
  quality: '质',
  footprint: '廓',
  identity: '全',
  itemValue: '值',
  totalCells: '格',
  avgCell: '均',
  batchFootprint: '批',
  batchQuality: '群',
  comboScan: '合',
  qualityFootprint: '鉴',
  categoryFootprint: '专',
  categoryQuality: '探',
  topQualityInfo: '顶',
  maxSizeInfo: '巨',
  topValueInfo: '首',
  rareCategory: '稀',
  maxQuality: '峰',
  qualityCells: '尺',
  qualityCount: '数',
  categoryCount: '件',
  qualityTotal: '账',
  categoryTotal: '总',
  qualityAvg: '平',
  categoryAvg: '价',
  sizeAvgPrice: '定',
  avgItemPrice: '仓',
};

/** 线索类型徽记 */
export function KindGlyph({ kind }: { kind: ClueKind }) {
  return <span className={`kind-glyph kind-${kind}`}>{KIND_GLYPH[kind] ?? '类'}</span>;
}

interface ClueCardProps {
  kind: ClueKind;
  grade: ClueGrade;
  /** 是否翻开（正面显示内容） */
  faceUp: boolean;
  text?: string | null;
  hiddenHint?: string;
  className?: string;
  highlight?: boolean;
  dimmed?: boolean;
  /** 官方线索名与星级（可选） */
  title?: string;
  stars?: number;
  /** 翻牌区域下方的附加内容（报价、状态等） */
  children?: ReactNode;
  footer?: ReactNode;
}

/** 线索卡：背面只显示品类与品级，翻牌后显示具体内容 */
export function ClueCard({
  kind,
  grade,
  faceUp,
  text,
  hiddenHint = '内容仅持有者可见',
  className = '',
  highlight = false,
  dimmed = false,
  title,
  stars,
  children,
  footer,
}: ClueCardProps) {
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  const prefersReducedMotion = useReducedMotion();
  const motionOff = reduceMotion || prefersReducedMotion;
  return (
    <div
      className={`clue-card clue-${grade}${highlight ? ' is-hot' : ''}${dimmed ? ' is-dim' : ''} ${className}`.trim()}
    >
      <div className="clue-flip">
        <motion.div
          className="clue-flip-inner"
          initial={false}
          animate={{ rotateY: faceUp ? 0 : 180 }}
          style={{ transformPerspective: 1000, transformStyle: 'preserve-3d', willChange: 'transform' }}
          transition={
            motionOff
              ? { duration: 0 }
              : { type: 'spring', stiffness: 260, damping: 26, mass: 0.82 }
          }
        >
          <div className="clue-face clue-front">
            <div className="clue-top">
              <span className="clue-kind">{title ?? CLUE_KIND_LABEL[kind]}</span>
              <GradeChip grade={grade} />
            </div>
            {stars ? <div className="clue-stars">{'★'.repeat(stars)}</div> : null}
            <div className="clue-text">{text ?? '—'}</div>
          </div>
          <div className="clue-face clue-back">
            <div className="clue-top">
              <span className="clue-kind">{CLUE_KIND_LABEL[kind]}</span>
              <GradeChip grade={grade} />
            </div>
            <div className="clue-sigil">
              <KindGlyph kind={kind} />
            </div>
            <div className="clue-hidden">{hiddenHint}</div>
          </div>
        </motion.div>
      </div>
      {children ? <div className="clue-extra">{children}</div> : null}
      {footer ? <div className="clue-footer">{footer}</div> : null}
    </div>
  );
}
