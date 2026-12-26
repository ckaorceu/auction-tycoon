import { PERSONAS } from '../engine/constants';
import type { PersonaId } from '../engine/types';

interface AvatarProps {
  persona: PersonaId | 'human';
  size?: number;
  className?: string;
  dim?: boolean;
}

/** 纯 CSS 头像：真人用金色「你」字圆章，AI 用角色代表字 + 主题色圆章 */
export function Avatar({ persona, size = 36, className = '', dim = false }: AvatarProps) {
  if (persona === 'human') {
    return (
      <span
        className={`avatar avatar-human ${className}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.42), opacity: dim ? 0.55 : 1 }}
        aria-label="你（真人玩家）"
      >
        我
      </span>
    );
  }
  const def = PERSONAS[persona];
  return (
    <span
      className={`avatar ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.44),
        color: def.color,
        borderColor: `${def.color}66`,
        background: `radial-gradient(circle at 32% 28%, ${def.color}44, rgba(14, 12, 10, 0.92))`,
        opacity: dim ? 0.55 : 1,
      }}
      aria-label={def.name}
    >
      {def.short}
    </span>
  );
}

export function playerDisplayName(persona: PersonaId | 'human', name: string): string {
  return persona === 'human' ? '你' : name;
}
