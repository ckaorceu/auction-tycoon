import type { AgentSkillId } from './agents';
import { clueTextForItem, footprintRangeLabel } from './clues';
import { CATEGORY_IDS, CATEGORY_NAME, QUALITY_NAME } from './constants';
import { deriveRng } from './rng';
import type {
  BlindBox,
  BoxItem,
  BoxKnowledge,
  CategoryId,
  ClueAttr,
  ClueKind,
  ItemKnowledge,
  Knowledge,
} from './types';

/** 代理人技能免费揭示产生的原文记录（不作为可售事实进入线索池） */
export interface AgentNote {
  /** 线索档案中的合成唯一键（如 agent:ya:r1） */
  id: string;
  title: string;
  kind: ClueKind;
  text: string;
  round: number;
}

export interface AgentRevealResult {
  knowledge: Knowledge;
  boxKnowledge: BoxKnowledge;
  notes: AgentNote[];
}

const fmtNum = (n: number): string => Math.round(n).toLocaleString('zh-CN');

/** 把若干属性写入某件藏品的知识（不可变；完整信息 identity 会补齐全部字段） */
export function learnAttrs(knowledge: Knowledge, item: BoxItem, attrs: readonly ClueAttr[]): Knowledge {
  if (attrs.length === 0) return knowledge;
  const prev = knowledge[item.id] ?? {};
  const next: ItemKnowledge = { ...prev };
  if (attrs.includes('identity')) {
    next.catalogId = item.catalogId;
    next.category = item.category;
    next.quality = item.quality;
    next.cells = item.cells.slice();
    next.w = item.w;
    next.h = item.h;
    next.size = item.size;
    next.exactPrice = item.value;
  } else {
    if (attrs.includes('category')) next.category = item.category;
    if (attrs.includes('quality')) next.quality = item.quality;
    if (attrs.includes('footprint')) {
      next.cells = item.cells.slice();
      next.w = item.w;
      next.h = item.h;
      next.size = item.size;
    }
    if (attrs.includes('itemSize')) next.size = item.size;
    if (attrs.includes('itemValue')) next.exactPrice = item.value;
  }
  return { ...knowledge, [item.id]: next };
}

function fullInfoText(it: BoxItem): string {
  return `${it.id} 号是「${it.name}」（${QUALITY_NAME[it.quality]}·${CATEGORY_NAME[it.category]}·¥${fmtNum(it.value)}，位于${footprintRangeLabel(it.cells)}）`;
}

function revealForItems(
  knowledge: Knowledge,
  items: BoxItem[],
  attrs: ClueAttr[],
  kind: ClueKind,
  title: string,
  noteId: string,
  round: number,
  lead: string,
): { knowledge: Knowledge; notes: AgentNote[] } {
  if (items.length === 0) {
    return {
      knowledge,
      notes: [{ id: noteId, title, kind, text: `${lead}：本盒没有符合条件的藏品。`, round }],
    };
  }
  let next = knowledge;
  for (const it of items) next = learnAttrs(next, it, attrs);
  const body = items.map((it) => clueTextForItem(it, kind, { itemId: it.id, kind, attrs })).join('；');
  return {
    knowledge: next,
    notes: [{ id: noteId, title, kind, text: `${lead}：${body}。`, round }],
  };
}

/**
 * 回合开始时的免费揭示（雅 / 叶瞬光 / 蕾米埃尔 / 妮可 / 南宫羽 / 艾莲）。
 * 只改变该玩家的单品知识与盒级知识，不消耗线索池，也不影响其他玩家。
 */
export function applyAgentRoundStart(
  skill: AgentSkillId,
  round: number,
  box: BlindBox,
  knowledge: Knowledge,
  boxKnowledge: BoxKnowledge,
  seed: number,
): AgentRevealResult {
  const noop: AgentRevealResult = { knowledge, boxKnowledge, notes: [] };

  if (skill === 'ya') {
    const q = (['C', 'B', 'A'] as const)[round - 1];
    if (!q) return noop;
    const items = box.items.filter((it) => it.quality === q);
    const res = revealForItems(
      knowledge,
      items,
      ['footprint', 'quality'],
      'qualityFootprint',
      `星见雅 · 分轮显形（${QUALITY_NAME[q]}）`,
      `agent:ya:r${round}`,
      round,
      `已显示全部 ${items.length} 件 ${QUALITY_NAME[q]}藏品的轮廓与品质`,
    );
    return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
  }

  if (skill === 'yeshunguang' && round >= 1 && round <= 3) {
    const perm = deriveRng(seed, 'agent-yeshunguang-cats').shuffle(CATEGORY_IDS);
    const cat = perm[round - 1]!;
    const items = box.items.filter((it) => it.category === cat);
    const res = revealForItems(
      knowledge,
      items,
      ['footprint', 'quality'],
      'qualityFootprint',
      `叶瞬光 · 品类揭示（${CATEGORY_NAME[cat]}）`,
      `agent:yeshunguang:r${round}`,
      round,
      `随机选择品类「${CATEGORY_NAME[cat]}」，已显示该品类全部 ${items.length} 件藏品的轮廓与品质`,
    );
    return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
  }

  if (skill === 'remiel' && round === 4) {
    const res = revealForItems(
      knowledge,
      box.items,
      ['quality'],
      'quality',
      '蕾米埃尔 · 品质全显',
      'agent:remiel:r4',
      round,
      `已显示全部 ${box.items.length} 件藏品的品质`,
    );
    return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
  }

  if (skill === 'nike') {
    if (round === 1 || round === 2) {
      const perm = deriveRng(seed, 'agent-nike-cats').shuffle(CATEGORY_IDS);
      const cat = perm[round - 1]!;
      const items = box.items.filter((it) => it.category === cat);
      const res = revealForItems(
        knowledge,
        items,
        ['category', 'quality'],
        'categoryQuality',
        `妮可 · 轮廓透视（${CATEGORY_NAME[cat]}）`,
        `agent:nike:r${round}`,
        round,
        `随机选择品类「${CATEGORY_NAME[cat]}」，已显示该品类全部 ${items.length} 件藏品的品质与品类`,
      );
      return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
    }
    if (round === 4) {
      const items = box.items.filter((it) => knowledge[it.id]?.quality !== undefined);
      const res = revealForItems(
        knowledge,
        items,
        ['footprint'],
        'batchFootprint',
        '妮可 · 轮廓透视（第 4 回合）',
        'agent:nike:r4',
        round,
        `已显示全部 ${items.length} 件「品质已知」藏品的轮廓`,
      );
      return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
    }
    return noop;
  }

  if (skill === 'nangongyu' && round === 1) {
    const cats: CategoryId[] = ['jewel', 'collect'];
    const items = box.items.filter((it) => cats.includes(it.category));
    const res = revealForItems(
      knowledge,
      items,
      ['footprint'],
      'categoryFootprint',
      '南宫羽 · 贵重检测',
      'agent:nangongyu:r1',
      round,
      `已显示「珠宝饰品」与「收藏纪念」全部 ${items.length} 件藏品的轮廓`,
    );
    return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
  }

  if (skill === 'ellen') {
    const items = box.items.filter((it) => it.category === 'collect');
    if (round === 1) {
      const prevStats = boxKnowledge.categoryStats?.collect ?? {};
      const nextBK: BoxKnowledge = {
        ...boxKnowledge,
        categoryStats: {
          ...(boxKnowledge.categoryStats ?? {}),
          collect: { ...prevStats, count: items.length },
        },
      };
      return {
        knowledge,
        boxKnowledge: nextBK,
        notes: [
          {
            id: 'agent:ellen:r1',
            title: '艾莲 · 收藏揭示（总数）',
            kind: 'categoryCount',
            text: `「收藏纪念」类藏品共 ${items.length} 件。`,
            round,
          },
        ],
      };
    }
    if (round === 2) {
      const res = revealForItems(
        knowledge,
        items,
        ['footprint'],
        'categoryFootprint',
        '艾莲 · 收藏揭示（轮廓）',
        'agent:ellen:r2',
        round,
        `已显示「收藏纪念」类全部 ${items.length} 件藏品的轮廓`,
      );
      return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
    }
    if (round === 3) {
      const res = revealForItems(
        knowledge,
        items,
        ['category', 'quality'],
        'categoryQuality',
        '艾莲 · 收藏揭示（品质与品类）',
        'agent:ellen:r3',
        round,
        `已显示「收藏纪念」类全部 ${items.length} 件藏品的品质与品类`,
      );
      return { knowledge: res.knowledge, boxKnowledge, notes: res.notes };
    }
    if (round === 4) {
      if (items.length === 0) {
        return {
          knowledge,
          boxKnowledge,
          notes: [
            {
              id: 'agent:ellen:r4',
              title: '艾莲 · 收藏揭示（1/3 完整信息）',
              kind: 'identity',
              text: '本盒没有「收藏纪念」类藏品。',
              round,
            },
          ],
        };
      }
      const rng = deriveRng(seed, 'agent-ellen-full', round);
      const picks = rng.shuffle(items).slice(0, Math.max(1, Math.ceil(items.length / 3)));
      const body = picks.map(fullInfoText).join('；');
      let next = knowledge;
      for (const it of picks) next = learnAttrs(next, it, ['identity']);
      return {
        knowledge: next,
        boxKnowledge,
        notes: [
          {
            id: 'agent:ellen:r4',
            title: '艾莲 · 收藏揭示（1/3 完整信息）',
            kind: 'identity',
            text: `随机显示「收藏纪念」类 ${picks.length}/${items.length} 件藏品的完整信息：${body}。`,
            round,
          },
        ],
      };
    }
  }

  return noop;
}

/** 赛维里安 · 额外揭示：拍得线索后随机显示 2 件尚未识别藏品的完整信息 */
export function applySeverianReveal(
  box: BlindBox,
  knowledge: Knowledge,
  seed: number,
  round: number,
  triggerFactId: string,
): { knowledge: Knowledge; note: AgentNote | null } {
  const unknown = box.items.filter((it) => knowledge[it.id]?.catalogId === undefined);
  if (unknown.length === 0) return { knowledge, note: null };
  const rng = deriveRng(seed, 'agent-severian', round, triggerFactId);
  const picks = rng.shuffle(unknown).slice(0, 2);
  let next = knowledge;
  for (const it of picks) next = learnAttrs(next, it, ['identity']);
  const body = picks.map(fullInfoText).join('；');
  return {
    knowledge: next,
    note: {
      id: `agent:severian:${triggerFactId}`,
      title: '赛维里安 · 额外揭示',
      kind: 'identity',
      text: `拍得线索额外显示 ${picks.length} 件藏品的完整信息：${body}。`,
      round,
    },
  };
}
