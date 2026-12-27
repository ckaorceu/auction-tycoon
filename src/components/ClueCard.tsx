import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { CLUE_GRADE_LABEL, CLUE_KIND_LABEL } from '../engine/constants';
import type { ClueGrade, ClueKind } from '../engine/types';
import { useGameStore } from '../store/gameStore';

export function GradeChip({ grade, small = false }: { grade: ClueGrade; small?: boolean }) {
  return <span className={`grade-chip grade-${grade}${small ? ' is-sm' : ''}`}>{CLUE_GRADE_LABEL[grade]}</span>;
}

/** 线索类型徽记：类 / 质 / 廓 / 全 */
export function KindGlyph({ kind }: { kind: ClueKind }) {
  const glyph = kind === 'identity' ? '全' : kind === 'quality' ? '质' : kind === 'footprint' ? '廓' : kind === 'itemValue' ? '值' : kind === 'totalCells' ? '格' : kind === 'avgCell' ? '均' : '类';
  return <span className={`kind-glyph kind-${kind}`}>{glyph}</span>;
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
  children,
  footer,
}: ClueCardProps) {
  const reduceMotion = useGameStore((s) => s.settings.reduceMotion);
  return (
    <div
      className={`clue-card clue-${grade}${highlight ? ' is-hot' : ''}${dimmed ? ' is-dim' : ''} ${className}`.trim()}
    >
      <div className="clue-flip">
        <motion.div
          className="clue-flip-inner"
          initial={false}
          animate={{ rotateY: faceUp ? 0 : 180 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.55, ease: 'easeOut' }}
        >
          <div className="clue-face clue-front">
            <div className="clue-top">
              <span className="clue-kind">{CLUE_KIND_LABEL[kind]}</span>
              <GradeChip grade={grade} />
            </div>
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
