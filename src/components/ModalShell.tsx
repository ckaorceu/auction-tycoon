import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { PanelIcon, type PanelIconName } from './IndustrialBits';

export interface ModalShellProps {
  title: string;
  icon?: PanelIconName;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

export function ModalShell({ title, icon = 'list', onClose, children, wide = false }: ModalShellProps) {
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
          <span className="modal-icon" aria-hidden="true"><PanelIcon name={icon} size={17} /></span>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭弹窗">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </motion.div>
    </motion.div>
  );
}
