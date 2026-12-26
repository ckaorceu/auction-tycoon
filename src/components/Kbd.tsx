import type { ReactNode } from 'react';

/** 键帽样式（快捷键提示用） */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
