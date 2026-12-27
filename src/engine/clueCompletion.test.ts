import { describe, expect, it } from 'vitest';
import { generateBlindBox } from './blindbox';

import { QUALITY_IDS } from './constants';
import { buildCandidateFilter, boxMoments, estimateRange, hasBoxKnowledge, boxKnowledgeGroupCount, widthOf } from './valuation';
import type { BoxKnowledge, Knowledge } from './types';
import { applyRoomAction, createRoomDoc, startRoomMatch, tickRoom } from '../online/mpFlow';
import { projectGameForViewer } from '../online/mpProjection';
import { createDefaultSave, normalizeSave } from '../store/storage';
import type { PersistedGame } from '../store/types';

describe('线索功能补全：排除约束、原文档案与账簿展示', () => {
  it('品质清点=0 与 最高品质上限 进入候选过滤器，硬边界仍 100% 包含真实总价', () => {
    for (let seed = 10; seed <= 50; seed++) {
      const box = generateBlindBox('nouveau', seed * 997);
      // 找一个本盒不存在的品质，测试 count=0 排除
      const absentQ = QUALITY_IDS.find((q) => !box.items.some((it) => it.quality === q));
      if (!absentQ) continue;
      const maxQ = [...QUALITY_IDS].reverse().find((q) => box.items.some((it) => it.quality === q))!;
      const bkReal: BoxKnowledge = {
        qualityStats: { [absentQ]: { count: 0 } },
        maxQuality: maxQ,
      };
      const f = buildCandidateFilter(box.items.length, {}, bkReal);
      expect(f.excludedQ.has(absentQ)).toBe(true);
      expect(f.excludedQ.has(maxQ)).toBe(false);
      const { hardLo, hardHi } = boxMoments(box.venue, box.items.length, {}, bkReal);
      expect(box.totalValue).toBeGreaterThanOrEqual(hardLo);
      expect(box.totalValue).toBeLessThanOrEqual(hardHi);
      expect(hasBoxKnowledge(bkReal)).toBe(true);
      expect(boxKnowledgeGroupCount(bkReal)).toBeGreaterThanOrEqual(2);
    }
  });

  it('已知某品质件数且已学满该件数时，剩余未知品质藏品候选排除该品质', () => {
    const box = generateBlindBox('mass', 4242);
    const q = QUALITY_IDS.find((x) => box.items.filter((it) => it.quality === x).length === 1);
    if (!q) return;
    const knownItem = box.items.find((it) => it.quality === q)!;
    const knowledge: Knowledge = { [knownItem.id]: { quality: q } };
    const bk: BoxKnowledge = { qualityStats: { [q]: { count: 1 } } };
    const filter = buildCandidateFilter(box.items.length, knowledge, bk);
    expect(filter.unknownForbidQ.has(q)).toBe(true);
    // 真值硬边界依然包含
    const m = boxMoments(box.venue, box.items.length, knowledge, bk);
    expect(box.totalValue).toBeGreaterThanOrEqual(m.hardLo);
    expect(box.totalValue).toBeLessThanOrEqual(m.hardHi);
    // 估值区间可正常计算
    const r = estimateRange(box.venue, box.items.length, knowledge, bk);
    expect(r.lo).toBeLessThanOrEqual(r.hi);
    expect(widthOf(r)).toBeGreaterThanOrEqual(0);
  });

  it('购买/共享/竞得/抢拍线索写入原文档案，且联机投影只发本人、存档归一化完整保留', () => {
    const now = 1_800_000_000_000;
    let doc = createRoomDoc({ roomId: 'j-room', code: 'JRN123', venue: 'nouveau', hostUid: 'u1', hostNickname: '甲', seed: 13579, publicSeed: 24680, now });
    for (let i = 0; i < 3; i++) {
      doc.seats[i]!.uid = `u${i + 1}`;
      doc.seats[i]!.isHuman = true;
      doc.seats[i]!.nickname = `玩家${i + 1}`;
      doc.seats[i]!.lastSeenAt = now;
    }
    let st = startRoomMatch(doc, 'u1', now);
    expect(st.ok).toBe(true);
    if (!st.ok) return;
    doc = st.doc;
    const sc = applyRoomAction(doc, doc.seats[0]!.playerId, 'startClues', {}, now + 50);
    if (sc.ok) doc = sc.doc;
    const p1 = doc.seats[0]!.playerId;
    const p2 = doc.seats[1]!.playerId;
    const offer = doc.onlinePersonal[p1]!.offers[0]!;
    const r = applyRoomAction(doc, p1, 'buyPersonal', { offerId: offer.id }, now + 100);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    doc = r.doc;
    const j1 = doc.game!.clueJournal?.[p1] ?? [];
    expect(j1.length).toBe(1);
    expect(j1[0]!.factId).toBe(offer.factId);
    expect(j1[0]!.source).toBe('personal');
    expect(j1[0]!.text.length).toBeGreaterThan(5);

    const v1 = projectGameForViewer(doc, p1)!;
    const v2 = projectGameForViewer(doc, p2)!;
    expect(v1.clueJournal?.[p1]?.length).toBe(1);
    expect(v2.clueJournal?.[p1]).toBeUndefined();
    expect(JSON.stringify(v2.clueJournal)).not.toContain(j1[0]!.text);

    const rSkip = applyRoomAction(doc, p1, 'skipPersonal', {}, now + 200);
    if (rSkip.ok) doc = rSkip.doc;
    const rSkip2 = applyRoomAction(doc, p2, 'skipPersonal', {}, now + 250);
    if (rSkip2.ok) doc = rSkip2.doc;
    doc = tickRoom(doc, now + 300_000).doc;
    const j1After = doc.game!.clueJournal?.[p1] ?? [];
    // 若推进到了共享阶段，共享线索原文应出现在本人档案中
    if (doc.game!.shared) {
      expect(j1After.some((e) => e.source === 'shared')).toBe(true);
      expect(j1After.some((e) => e.text === doc.game!.shared!.text)).toBe(true);
    }
    const baseSave = createDefaultSave(Date.now());
    const mockGame = {
      ...doc.game!,
      mode: 'season' as const,
      recorded: false,
    } as unknown as PersistedGame;
    const res = normalizeSave({ ...baseSave, phase: doc.phase, game: mockGame }, Date.now());
    expect(res).not.toBeNull();
    expect(res!.save.game!.clueJournal?.[p1]?.[0]).toEqual(j1[0]);
  });
});
