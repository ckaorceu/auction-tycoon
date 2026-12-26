import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';

/** 全局提示条（替代 alert）：购买失败、出价错误、领先提示等 */
export function Toasts() {
  const toasts = useGameStore((s) => s.toasts);
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`toast toast-${t.tone}`}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.22 }}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
