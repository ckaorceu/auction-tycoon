import { motion } from 'framer-motion';
import { achievementDef } from '../engine/achievements';

/** 新解锁成就横幅（结算面板 / 赛季结算页共用） */
export function UnlockBanner({ ids }: { ids: string[] }) {
  const defs = ids.map((id) => achievementDef(id)).filter((d): d is NonNullable<ReturnType<typeof achievementDef>> => Boolean(d));
  if (defs.length === 0) return null;
  return (
    <div className="unlock-banner">
      {defs.map((def) => (
        <motion.div
          key={def.id}
          className="unlock-item"
          initial={{ scale: 0.82, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 17 }}
        >
          <span className="unlock-icon" aria-hidden="true">
            {def.icon}
          </span>
          <div className="unlock-text">
            <b>成就解锁 · {def.name}</b>
            <span>{def.desc}</span>
          </div>
        </motion.div>
      ))}
    </div>
  );
}
