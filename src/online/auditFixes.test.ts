import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateBlindBox } from '../engine/blindbox';
import {
  applyFactForPlayer,
  boxAvgCellPrice,
  boxTotalCells,
  drawPersonalOffers,
} from '../engine/clues';
import { estimateRange, itemRange } from '../engine/valuation';
import { HUMAN_ID, VENUES } from '../engine/constants';
import { createRng } from '../engine/rng';
import type { BoxKnowledge, Knowledge } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { MemoryMpRepository } from './memoryRepo';
import { RoomService } from './roomService';
import { applyRoomAction, createRoomDoc, startRoomMatch } from './mpFlow';
import { projectGameForViewer } from './mpProjection';
import * as activeRoomMemo from './activeRoomMemo';

describe('自检问题修复回归（v1.5）', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('价值线索直接给出精确价、不泄露名称，单品区间锁定为该价格', () => {
    const box = generateBlindBox('mass', 777);
    const top = [...box.items].sort((a, b) => b.value - a.value)[0]!;
    const fact = box.facts.find((f) => f.itemId === top.id && f.kind === 'itemValue');
    if (!fact) throw new Error('缺少最高价藏品价值线索');
    const { knowledge } = applyFactForPlayer(box, {}, {}, fact.id);
    expect(knowledge[top.id]?.exactPrice).toBe(top.value);
    expect(knowledge[top.id]?.catalogId).toBeUndefined();
    expect(itemRange('mass', knowledge[top.id])).toEqual({ lo: top.value, hi: top.value });
    const poolOffers = drawPersonalOffers(box.facts, knowledge, 'mass', createRng('iv-test'), 10);
    expect(poolOffers.some((o) => o.factId === fact.id)).toBe(false);
  });

  it('均价线索 + 占格线索组合可直接精算总价，估值区间 100% 含真值且宽度极窄', () => {
    for (const venue of ['mass', 'nouveau', 'tycoon'] as const) {
      for (let seed = 1; seed <= 40; seed++) {
        const box = generateBlindBox(venue, seed * 1301);
        const k: Knowledge = {};
        const bk0: BoxKnowledge = {};
        const r1 = applyFactForPlayer(box, k, bk0, '0:totalCells');
        const r2 = applyFactForPlayer(box, r1.knowledge, r1.boxKnowledge, '0:avgCell');
        expect(r2.boxKnowledge.totalCells).toBe(boxTotalCells(box));
        expect(r2.boxKnowledge.avgCellPrice).toBe(boxAvgCellPrice(box));
        const range = estimateRange(venue, box.items.length, r2.knowledge, r2.boxKnowledge);
        expect(range.lo).toBeLessThanOrEqual(box.totalValue);
        expect(range.hi).toBeGreaterThanOrEqual(box.totalValue);
        expect(range.hi - range.lo).toBeLessThanOrEqual(30_000);
      }
    }
  });

  it('传入单调包络后，连续买线索（含均价/占格/价值）估值宽度绝不增加', () => {
    const box = generateBlindBox('nouveau', 54321);
    let k: Knowledge = {};
    let bk: BoxKnowledge = {};
    let prev = estimateRange('nouveau', box.items.length, k, bk);
    for (const f of box.facts) {
      const r = applyFactForPlayer(box, k, bk, f.id);
      k = r.knowledge;
      bk = r.boxKnowledge;
      const next = estimateRange('nouveau', box.items.length, k, bk, prev);
      expect(next.hi - next.lo).toBeLessThanOrEqual(prev.hi - prev.lo);
      expect(next.lo).toBeGreaterThanOrEqual(VENUES.nouveau.refRange.lo);
      prev = next;
    }
  });

  it('联机盒级均价/占格知识与私线索只投影给本人，其他玩家视图不含其值', () => {
    const now = 1_800_000_000_000;
    const created = createRoomDoc({
      roomId: 'bk-room',
      code: 'BKTEST',
      venue: 'mass',
      hostUid: 'u1',
      hostNickname: '甲',
      seed: 13579,
      publicSeed: 24680,
      now,
    });
    created.seats[1]!.uid = 'u2';
    created.seats[1]!.isHuman = true;
    const st = startRoomMatch(created, 'u1', now);
    if (!st.ok) throw new Error(st.error);
    let doc = applyRoomAction(st.doc, 'p1', 'startClues', {}, now).doc;

    // 从线索池中挑一条仍存在的盒级均价/占格线索放入 p1 的候选让 p1 购买
    const boxFact = doc.game!.pool.find((f) => f.kind === 'avgCell' || f.kind === 'totalCells');
    if (!boxFact) throw new Error('线索池中缺少盒级均价/占格线索');
    doc.onlinePersonal['p1']!.offers = [
      { id: 'o-box', factId: boxFact.id, kind: boxFact.kind, grade: boxFact.grade, price: boxFact.grade === 'epic' ? 90_000 : 60_000 },
    ];
    const b = applyRoomAction(doc, 'p1', 'buyPersonal', { offerId: 'o-box' }, now + 10);
    if (!b.ok) throw new Error(b.error);
    doc = b.doc;

    const proj1 = projectGameForViewer(doc, 'p1')!;
    const proj2 = projectGameForViewer(doc, 'p2')!;
    if (boxFact.kind === 'avgCell') {
      expect(proj1.boxKnowledge?.p1?.avgCellPrice).toBeDefined();
    } else {
      expect(proj1.boxKnowledge?.p1?.totalCells).toBeDefined();
    }
    expect(proj1.boxKnowledge?.p2).toBeUndefined();
    expect(proj2.boxKnowledge?.p1).toBeUndefined();
    // 公共日志不出现盒级线索正文数值
    const logs = proj2.log.map((l) => l.text).join('\n');
    if (boxFact.kind === 'avgCell') expect(logs).not.toContain(String(boxAvgCellPrice(doc.game!.box)));
    expect(logs).toContain(`【${boxFact.grade === 'epic' ? '珍稀' : '稀有'}】`);
  });

  it('快速匹配：退房不残留 matched 记录，再次主动匹配生成全新房间而非拉回旧房', async () => {
    const repo = new MemoryMpRepository();
    let clock = 1_800_000_000_000;
    const svc = new RoomService(repo, { now: () => clock });
    // 首次主动开始匹配（入队）+ 等满单人兜底时长后成团
    await svc.matchPoll('u-new-1', 'mass', '甲', { forceNew: true });
    clock += 8_100;
    const first = await svc.matchPoll('u-new-1', 'mass', '甲');
    expect(first.matched).toBe(true);
    const firstRoomId = first.roomId!;

    // 退房后再后台轮询一次 matchPoll（不 forceNew）：不应被拉回旧房
    await svc.leaveRoom('u-new-1', firstRoomId);
    clock += 3_000;
    const pollAfterLeave = await svc.matchPoll('u-new-1', 'mass', '甲');
    expect(pollAfterLeave.roomId).not.toBe(firstRoomId);

    // 主动再次开始匹配（forceNew）→ 新房间
    await svc.matchPoll('u-new-1', 'mass', '甲', { forceNew: true });
    clock += 8_100;
    const fresh = await svc.matchPoll('u-new-1', 'mass', '甲');
    expect(fresh.matched).toBe(true);
    expect(fresh.roomId).toBeTruthy();
    expect(fresh.roomId).not.toBe(firstRoomId);
  });

  it('单机最终拍卖打开/关闭弹窗按剩余时间冻结，而不是关闭后重置满 30 秒', () => {
    vi.useFakeTimers();
    const t0 = 1_700_000_000_000;
    vi.setSystemTime(t0);
    const store = useGameStore;
    // 注入一局进行中的最终拍卖
    const box = generateBlindBox('mass', 999);
    const st = store.getState();
    st.bootstrapFromSave(null);
    store.setState({
      phase: 'FINAL_AUCTION',
      game: {
        mode: 'season',
        venue: 'mass',
        seed: 999,
        gameNumber: 1,
        totalGames: 8,
        lineup: ['nangong', 'kafka', 'conservative'],
        box,
        pool: box.facts.slice(),
        round: 4,
        players: st.season ? [
          { id: HUMAN_ID, name: '你', persona: 'human', isHuman: true, coins: 3_000_000, cumulativeBefore: 0, cumulative: 0, winsBefore: 0, spend: { entry: 50_000, personalClue: 0, preciousClue: 0, earlyBid: 0 }, hostility: 0, cluesAcquired: 0 },
        ] : [],
        knowledge: { [HUMAN_ID]: {} },
        earlyBid: { used: false, by: null, round: 0, fee: 0, extraClue: null },
        personal: { offers: [], boughtOfferId: null },
        shared: null,
        clueAuction: null,
        finalAuction: {
          startPrice: 720_000, currentPrice: 720_000, highBidderId: null, order: [HUMAN_ID], turnIndex: 0,
          bidsUsed: { [HUMAN_ID]: 0 }, bidChances: 5, consecutivePasses: 0, passedOut: [], totalBids: 0,
          finished: false, winnerId: null, pricePaid: 0,
        },
        turnDeadline: t0 + 30_000,
        phaseDeadline: null,
        stepCount: 0,
        log: [],
        logSeq: 0,
        settlement: null,
        startedAt: t0,
        recorded: false,
      },
    });
    vi.setSystemTime(t0 + 8_000); // 过了 8 秒，剩 22 秒
    useGameStore.getState().openModal('clues');
    expect(useGameStore.getState().game?.turnDeadline).toBeNull();
    vi.setSystemTime(t0 + 20_000); // 弹窗里待了 12 秒
    useGameStore.getState().closeModal();
    const dl = useGameStore.getState().game?.turnDeadline ?? 0;
    expect(dl - (t0 + 20_000)).toBe(22_000); // 仍是剩余 22 秒，没有回满 30 秒
  });
});

describe('v1.6 联机房间记忆与刷新恢复', () => {
  const store = new Map<string, string>();
  const origSession = globalThis.sessionStorage;

  const fakeStorage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => { store.delete(k); },
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  } as Storage;

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'sessionStorage', { value: fakeStorage, configurable: true, writable: true });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'sessionStorage', { value: origSession, configurable: true, writable: true });
  });

  it('保存后可恢复同房同账号，跨账号或超时记录自动拒绝并清理', () => {
    const mod = activeRoomMemo;
    // 固定时钟，避免跨毫秒边界导致 savedAt 与 now 不一致（偶发失败）
    const now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      mod.saveActiveRoomMemo('room-1', 'ABC123', 'user-a');
      expect(mod.loadActiveRoomMemo(now)).toEqual({ roomId: 'room-1', code: 'ABC123', uid: 'user-a', savedAt: now });
      expect(mod.canResumeRoom(mod.loadActiveRoomMemo(now), 'user-a', now)).toBe(true);
      expect(mod.canResumeRoom(mod.loadActiveRoomMemo(now), 'user-b', now)).toBe(false);
      expect(mod.canResumeRoom(mod.loadActiveRoomMemo(now), null, now)).toBe(false);
      expect(mod.canResumeRoom(mod.loadActiveRoomMemo(now), 'user-a', now + 12 * 60 * 60 * 1000 + 1)).toBe(false);
      expect(mod.loadActiveRoomMemo(now + 13 * 60 * 60 * 1000)).toBeNull();
      expect(store.size).toBe(0);
    } finally {
      clock.mockRestore();
    }
  });

  it('损坏 JSON 与缺字段记录不会导致恢复崩溃', () => {
    const mod = activeRoomMemo;
    store.set('auction-mp-active-room-v1', '{bad json');
    expect(mod.loadActiveRoomMemo()).toBeNull();
    expect(store.size).toBe(0);
    store.set('auction-mp-active-room-v1', JSON.stringify({ roomId: 'r', uid: 'u' }));
    expect(mod.loadActiveRoomMemo()).toBeNull();
    mod.clearActiveRoomMemo();
    expect(store.size).toBe(0);
  });
});
