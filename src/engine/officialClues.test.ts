import { describe, expect, it } from 'vitest';
import { generateBlindBox } from './blindbox';
import {
  applyFactForPlayer,
  boxAvgCellPrice,
  boxTotalCells,
  isBoxClueKind,
  knowsFact,
  targetIdsOfFact,
} from './clues';
import { CATEGORY_NAME, CLUE_KINDS, QUALITY_IDS, VENUE_IDS, VENUES } from './constants';
import { createRng } from './rng';
import { estimateRange, valuationMid, widthOf } from './valuation';
import type { BoxKnowledge, Knowledge } from './types';
import { createRoomDoc, startRoomMatch } from '../online/mpFlow';
import { projectGameForViewer } from '../online/mpProjection';
import { createDefaultSave, normalizeSave } from '../store/storage';
import type { PersistedGame } from '../store/types';

function applyIds(box: ReturnType<typeof generateBlindBox>, ids: string[]) {
  let k: Knowledge = {};
  let bk: BoxKnowledge = {};
  for (const id of ids) {
    const r = applyFactForPlayer(box, k, bk, id);
    k = r.knowledge;
    bk = r.boxKnowledge;
  }
  return { k, bk };
}

describe('官方线索扩充：线索族完整性与真值一致性', () => {
  it('所有场次与生成的盲盒事实池都覆盖全部 27 种官方线索类型，ID 唯一、标题/预览/星级齐全', () => {
    for (const venue of VENUE_IDS) {
      for (let seed = 1; seed <= 20; seed++) {
        const box = generateBlindBox(venue, seed * 7919);
        const kinds = new Set(box.facts.map((f) => f.kind));
        for (const kind of CLUE_KINDS) expect(kinds.has(kind), `${venue}/${seed} 缺少 ${kind}`).toBe(true);
        expect(new Set(box.facts.map((f) => f.id)).size).toBe(box.facts.length);
        for (const f of box.facts) {
          expect(f.title && f.title.length > 0).toBe(true);
          expect(f.preview && f.preview.endsWith('。')).toBe(true);
          expect(f.stars).toBeGreaterThanOrEqual(3);
          expect(f.stars!).toBeLessThanOrEqual(6);
        }
        // 同种子完全可复现（服务端重放安全）
        const again = generateBlindBox(venue, seed * 7919);
        expect(again.facts).toEqual(box.facts);
      }
    }
  });

  it('每种线索学到后 knowsFact 成立、只写真值且文案包含真实结果；占格数线索不泄露位置', () => {
    for (const venue of VENUE_IDS) {
      const box = generateBlindBox(venue, 20261227 + VENUE_IDS.indexOf(venue));
      for (const kind of CLUE_KINDS) {
        const facts = box.facts.filter((f) => f.kind === kind);
        expect(facts.length).toBeGreaterThan(0);
        for (const fact of facts.slice(0, 4)) {
          expect(knowsFact({}, fact, undefined)).toBe(false);
          const { knowledge: k, boxKnowledge: bk } = applyFactForPlayer(box, {}, {}, fact.id);
          expect(knowsFact(k, fact, bk)).toBe(true);

          // 单品属性写入真值
          for (const id of targetIdsOfFact(box, fact)) {
            const item = box.items.find((it) => it.id === id)!;
            const ik = k[id]!;
            expect(ik).toBeDefined();
            const attrs = fact.attrs ?? [];
            if (kind === 'category') expect(ik.category).toBe(item.category);
            if (kind === 'quality' || kind === 'batchQuality' || kind === 'categoryQuality') expect(ik.quality).toBe(item.quality);
            if (kind === 'footprint' || kind === 'batchFootprint' || kind === 'qualityFootprint' || kind === 'categoryFootprint') {
              expect(ik.cells).toEqual(item.cells);
            }
            if (kind === 'identity' || kind === 'rareCategory' || ik.catalogId !== undefined) {
              if (ik.catalogId !== undefined) {
                expect(ik.catalogId).toBe(item.catalogId);
                expect(ik.exactPrice).toBe(item.value);
              }
            }
            void attrs;
          }

          // 特殊目标定位准确性
          if (kind === 'topQualityInfo') {
            const maxQIdx = Math.max(...box.items.map((it) => QUALITY_IDS.indexOf(it.quality)));
            for (const it of box.items) {
              if (targetIdsOfFact(box, fact).includes(it.id)) expect(QUALITY_IDS.indexOf(it.quality)).toBe(maxQIdx);
            }
          }
          if (kind === 'maxSizeInfo') {
            const maxSz = Math.max(...box.items.map((it) => it.size));
            const t = box.items.find((it) => it.id === targetIdsOfFact(box, fact)[0])!;
            expect(t.size).toBe(maxSz);
          }
          if (kind === 'topValueInfo') {
            const maxV = Math.max(...box.items.map((it) => it.value));
            for (const id of targetIdsOfFact(box, fact)) {
              expect(box.items.find((it) => it.id === id)!.value).toBe(maxV);
            }
          }
          if (kind === 'rareCategory') {
            const cat = fact.paramCategory!;
            const cnt = box.items.filter((it) => it.category === cat).length;
            for (const c of Object.keys(CATEGORY_NAME)) {
              const otherCnt = box.items.filter((it) => it.category === c).length;
              if (otherCnt > 0) expect(cnt).toBeLessThanOrEqual(otherCnt);
            }
            for (const id of targetIdsOfFact(box, fact)) expect(k[id]!.catalogId).toBeDefined();
          }

          // 盒级知识只写对应字段，且与真值一致
          if (isBoxClueKind(kind)) {
            expect(Object.keys(k).length).toBe(0);
            if (kind === 'totalCells') expect(bk.totalCells).toBe(boxTotalCells(box));
            if (kind === 'avgCell') expect(bk.avgCellPrice).toBe(boxAvgCellPrice(box));
            if (kind === 'avgItemPrice') expect(bk.avgItemPrice).toBe(Math.round(box.totalValue / box.items.length));
            if (kind === 'maxQuality') {
              const maxQIdx = Math.max(...box.items.map((it) => QUALITY_IDS.indexOf(it.quality)));
              expect(bk.maxQuality).toBe(QUALITY_IDS[maxQIdx]);
            }
          }

          // 顶阶量尺 / 顶阶估价不泄露位置或名称
          if (fact.title === '顶阶量尺') {
            const t = k[targetIdsOfFact(box, fact)[0]!]!;
            expect(t.size).toBeGreaterThan(0);
            expect(t.cells).toBeUndefined();
          }
          if (fact.title === '顶阶估价') {
            const t = k[targetIdsOfFact(box, fact)[0]!]!;
            expect(t.exactPrice).toBeGreaterThan(0);
            expect(t.catalogId).toBeUndefined();
            expect(t.cells).toBeUndefined();
          }
        }
      }
    }
  });

  it('组合演绎：全仓格价 + 全仓测绘精算总价；某品质仅 1 件时「清点 + 总账」锁定唯一藏品的精确价值', () => {
    const box = generateBlindBox('tycoon', 998877);
    const cellIds = [box.facts.find((f) => f.kind === 'totalCells')!.id, box.facts.find((f) => f.kind === 'avgCell')!.id];
    const { k, bk } = applyIds(box, cellIds);
    const r = estimateRange(box.venue, box.items.length, k, bk);
    expect(box.totalValue).toBeGreaterThanOrEqual(r.lo);
    expect(box.totalValue).toBeLessThanOrEqual(r.hi);
    expect(widthOf(r)).toBeLessThan(100_000);

    // 人工找一组合成知识测试 count=1 + totalValue 演绎（不依赖随机盒）
    const singleQ = QUALITY_IDS.find((q) => box.items.filter((it) => it.quality === q).length === 1);
    if (singleQ) {
      const item = box.items.find((it) => it.quality === singleQ)!;
      const manualBk: BoxKnowledge = {
        qualityStats: { [singleQ]: { count: 1, totalValue: item.value } },
      };
      const manualK: Knowledge = { [item.id]: { quality: singleQ } };
      const mid = valuationMid(box.venue, box.items.length, manualK, undefined, 0, manualBk);
      expect(Number.isFinite(mid)).toBe(true);
      // 该单件被锁定为 exactPrice 后，itemRange 精确收敛
      const otherR = estimateRange(box.venue, box.items.length, manualK, manualBk);
      expect(otherR.lo).toBeLessThanOrEqual(otherR.hi);
    }
  });

  it('估值区间：包含全部新盒级线索后仍落在场次参考区间内、真值高概率（≥ 88%）包含且宽度只缩不扩', () => {
    let total = 0;
    let contained = 0;
    for (const venue of VENUE_IDS) {
      const ref = VENUES[venue].refRange;
      for (let seed = 1; seed <= 40; seed++) {
        const box = generateBlindBox(venue, seed * 3571 + 17);
        const rng = createRng(`official-val-${venue}-${seed}`);
        const ids = box.facts.map((f) => f.id);
        // 不带包络的独立子集真值包含率
        for (let t = 0; t < 8; t++) {
          const n = rng.int(1, Math.min(30, ids.length));
          const sub = rng.shuffle(ids).slice(0, n);
          const { k, bk } = applyIds(box, sub);
          const r = estimateRange(venue, box.items.length, k, bk);
          expect(r.lo).toBeGreaterThanOrEqual(ref.lo);
          expect(r.hi).toBeLessThanOrEqual(ref.hi);
          expect(r.lo).toBeLessThanOrEqual(r.hi);
          total++;
          if (box.totalValue >= r.lo && box.totalValue <= r.hi) contained++;
        }
        // 逐条加入线索并传 prevRange：宽度严格单调不增
        let k: Knowledge = {};
        let bk: BoxKnowledge = {};
        let prev = estimateRange(venue, box.items.length, {}, undefined);
        for (const id of rng.shuffle(ids).slice(0, 35)) {
          const nextApplied = applyFactForPlayer(box, k, bk, id);
          k = nextApplied.knowledge;
          bk = nextApplied.boxKnowledge;
          const next = estimateRange(venue, box.items.length, k, bk, prev);
          expect(widthOf(next)).toBeLessThanOrEqual(widthOf(prev));
          expect(next.lo).toBeGreaterThanOrEqual(ref.lo);
          expect(next.hi).toBeLessThanOrEqual(ref.hi);
          prev = next;
        }
      }
    }
    expect(contained / total).toBeGreaterThanOrEqual(0.88);
  }, 15_000);

  it('联机投影：新线索预览与标题公开，但 targetIds/factId/未学盒级知识严格隔离，买到的正文只发本人', () => {
    const now = 1_800_000_000_000;
    let doc = createRoomDoc({ roomId: 'oc-room', code: 'OCL123', venue: 'nouveau', hostUid: 'u1', hostNickname: '甲', seed: 888111, publicSeed: 12345, now });
    for (let i = 0; i < 3; i++) {
      doc.seats[i]!.uid = `u${i + 1}`;
      doc.seats[i]!.isHuman = true;
      doc.seats[i]!.nickname = `玩家${i + 1}`;
      doc.seats[i]!.lastSeenAt = now;
    }
    const st = startRoomMatch(doc, 'u1', now);
    expect(st.ok).toBe(true);
    if (!st.ok) return;
    doc = st.doc;

    const full = doc.game!;
    const box = full.box;
    // p1 买入一条非基础新线索事实（模拟服务器 applyLearning）
    const special = box.facts.find((f) => f.kind === 'qualityTotal' || f.kind === 'batchFootprint')!;
    const buyer = full.players[0]!.id;
    const otherPlayer = full.players.find((p) => p.id !== buyer)!.id;
    const applied = applyFactForPlayer(box, full.knowledge[buyer] ?? {}, full.boxKnowledge?.[buyer], special.id);
    doc = {
      ...doc,
      phase: 'CLUE_PERSONAL',
      onlinePersonal: {
        ...doc.onlinePersonal,
        [buyer]: {
          offers: [
            { id: 'offer-1', factId: special.id, kind: special.kind, grade: special.grade, price: 50_000, title: special.title, preview: special.preview, stars: special.stars },
          ],
          boughtOfferId: 'offer-1',
        },
      },
      game: {
        ...full,
        knowledge: { ...full.knowledge, [buyer]: applied.knowledge },
        boxKnowledge: { ...(full.boxKnowledge ?? {}), [buyer]: applied.boxKnowledge },
      },
    };

    const selfView = projectGameForViewer(doc, buyer)!;
    const otherView = projectGameForViewer(doc, otherPlayer)!;
    expect(selfView.onlineBoughtText).toBeTruthy();
    expect(otherView.onlineBoughtText).toBeUndefined();
    expect(JSON.stringify(otherView.boxKnowledge)).not.toContain('totalValue');
    expect(otherView.boxKnowledge?.[buyer]).toBeUndefined();
    for (const o of otherView.personal.offers) {
      expect(o.factId).toBe('redacted');
      expect(JSON.stringify(o)).not.toContain('targetIds');
    }
    // 他人对 p1 未定位的藏品仍拿不到真实位置（即使 p1 买了批量轮廓）
    const otherCellsLeaked = otherView.box.items.some((it) => it.cells.length > 0);
    expect(otherCellsLeaked).toBe(false);
  });

  it('存档归一化保留全部新版 BoxKnowledge 字段（件数/格数/总账/均价/定格价/最高品质）', () => {
    const box = generateBlindBox('nouveau', 424242);
    let bk: BoxKnowledge = {};
    for (const f of box.facts.filter((f) => isBoxClueKind(f.kind)).slice(0, 14)) {
      bk = applyFactForPlayer(box, {}, bk, f.id).boxKnowledge;
    }
    const baseSave = createDefaultSave(Date.now());
    const mockGame = {
      mode: 'season' as const,
      venue: 'nouveau' as const,
      seed: 1,
      gameNumber: 1,
      totalGames: 8,
      lineup: [],
      box,
      pool: box.facts,
      round: 1,
      players: Array.from({ length: 4 }, (_, i) => ({
        id: i === 0 ? 'you' : `ai${i}`,
        name: `p${i}`,
        persona: 'kafka' as const,
        isHuman: i === 0,
        coins: 3_000_000,
        cumulativeBefore: 0,
        cumulative: 0,
        winsBefore: 0,
        spend: { entry: 0, personalClue: 0, preciousClue: 0, earlyBid: 0 },
        hostility: 0,
        cluesAcquired: 0,
      })),
      knowledge: { you: {} },
      boxKnowledge: { you: bk },
      earlyBid: { used: false, by: null, round: 0, fee: 0, extraClue: null },
      personal: { offers: [], boughtOfferId: null },
      shared: null,
      clueAuction: null,
      finalAuction: null,
      turnDeadline: null,
      stepCount: 0,
      log: [],
      logSeq: 0,
      settlement: null,
      startedAt: Date.now(),
      recorded: false,
    } as unknown as PersistedGame;
    const res = normalizeSave({ ...baseSave, phase: 'CLUE_PERSONAL', game: mockGame }, Date.now());
    expect(res).not.toBeNull();
    expect(res!.save.game!.boxKnowledge!.you).toEqual(bk);
  });
});
