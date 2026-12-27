import { clueTextForFact } from '../engine/clues';
import type { Phase } from '../engine/types';
import type { PersistedGame } from '../store/types';
import { isOnlineSeat } from './mpFlow';
import type { MpDoc, MpOnlineMeta, MpSeatPublic, MpSnapshot } from './mpTypes';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 白名单投影：只把 viewer 有权知道的数据拼进新对象，绝不整包复制后删字段 */
export function projectGameForViewer(doc: MpDoc, viewerPlayerId: string): PersistedGame | null {
  const full = doc.game;
  if (!full) return null;
  const revealAll = doc.phase === 'REVEAL' || doc.phase === 'SETTLEMENT';
  const ownKnowledge = full.knowledge[viewerPlayerId] ?? {};

  // 1) 藏品列表：未定位（viewer 未掌握轮廓/完整身份）时只下发编号与已学属性，绝不下发真实位置/锚点格与尺寸真值；
  //    编号牌在箱下「待定位编号栏」展示，位置只随轮廓线索在箱内展开。
  const items = full.box.items.map((it) => {
    const located = Boolean(ownKnowledge[it.id]?.cells && ownKnowledge[it.id]!.cells!.length > 0);
    if (revealAll || located) return clone(it);
    return {
      id: it.id,
      catalogId: 0,
      name: '',
      category: 'tactical' as const,
      quality: 'C' as const,
      cells: [],
      w: 0,
      h: 0,
      size: 0,
      value: 0,
    };
  });

  // 2) 我购入的个人线索预计算文本（替代客户端查 factId 反推）
  const entry = doc.onlinePersonal[viewerPlayerId];
  let boughtText: string | undefined;
  if (entry?.boughtOfferId) {
    const bo = entry.offers.find((o) => o.id === entry.boughtOfferId);
    const fact = bo ? full.box.facts.find((f) => f.id === bo.factId) : undefined;
    if (fact) boughtText = clueTextForFact(full.box, fact);
  }

  // 3) 公共线索事实池：未揭晓只下发共享线索这一条公开事实（用虚拟 id，不暴露 factId 结构）
  const sharedFact = full.shared ? full.box.facts.find((f) => f.id === full.shared!.factId) : undefined;
  const projectedFacts = revealAll
    ? clone(full.box.facts)
      : sharedFact && full.shared
        ? [{ id: 'public-shared', kind: sharedFact.kind, grade: sharedFact.grade, itemId: -1, title: sharedFact.title, preview: sharedFact.preview, stars: sharedFact.stars }]
        : [];

  // 4) 提前竞拍附赠私线索：只发本人，其他人连 text 都拿不到
  const extra = full.earlyBid.extraClue;
  const canSeeExtra = Boolean(extra && (full.earlyBid.by === viewerPlayerId || revealAll));

  const proj: PersistedGame = {
    mode: 'online',
    venue: full.venue,
    seed: doc.publicSeed, // 独立展示种子，与生成盲盒的种子无任何关系
    gameNumber: full.gameNumber,
    totalGames: full.totalGames,
    lineup: clone(full.lineup),
    box: {
      venue: full.box.venue,
      seed: 0, // 清零盲盒种子
      items,
      totalValue: revealAll ? full.box.totalValue : 0, // 揭晓前隐藏总价值
      refRange: { ...full.box.refRange },
      facts: projectedFacts,
    },
    pool: [], // 线索池永不下发
    round: full.round,
    players: full.players.map((p) => ({ ...clone(p), hostility: 0 })),
    knowledge: { [viewerPlayerId]: clone(ownKnowledge) }, // 只发自己的私线索知识库
    boxKnowledge: { [viewerPlayerId]: clone(full.boxKnowledge?.[viewerPlayerId] ?? {}) }, // 盒级均价/占格知识也只发本人
    clueJournal: { [viewerPlayerId]: clone(full.clueJournal?.[viewerPlayerId] ?? []) }, // 已购线索原文档案只发本人
    earlyBid: {
      used: full.earlyBid.used,
      by: full.earlyBid.by,
      round: full.earlyBid.round,
      fee: full.earlyBid.fee,
      extraClue: canSeeExtra && extra ? { factId: 'owned', kind: extra.kind, text: extra.text } : null,
    },
    personal: entry
      ? {
          offers: entry.offers.map((o) => ({
            id: o.id,
            factId: 'redacted', // 洗掉 `${itemId}:${kind}` 结构，防未买反推藏品编号
            kind: o.kind,
            grade: o.grade,
            price: o.price,
            soldOut: false, // 服务端已在他人购买时自动换新补满，不会留下「被买走」灰卡
            // 官方公开信息：线索名（类型）与 PreviewDesc（带 ? 模板）与星级；绝不含 targetIds / factId
            title: o.title,
            preview: o.preview,
            stars: o.stars,
          })),
          boughtOfferId: entry.boughtOfferId,
        }
      : { offers: [], boughtOfferId: null },
    shared: full.shared
      ? {
          factId: 'public-shared',
          kind: full.shared.kind,
          text: full.shared.text,
          title: full.shared.title,
          preview: full.shared.preview,
          grade: full.shared.grade,
          stars: full.shared.stars,
        }
      : null,
    clueAuction: full.clueAuction
      ? {
          ...clone(full.clueAuction),
          lots: full.clueAuction.lots.map((l) => ({ ...l, factId: 'redacted' })),
        }
      : null,
    finalAuction: full.finalAuction ? clone(full.finalAuction) : null,
    turnDeadline: full.turnDeadline, // 相对服务端 deadline，客户端只用来显示倒计时
    phaseDeadline: doc.phaseDeadline,
    stepCount: 0,
    log: clone(full.log), // 服务端写入时已保证日志无私线索正文
    logSeq: full.logSeq,
    settlement: full.settlement ? clone(full.settlement) : null,
    startedAt: full.startedAt,
    recorded: true,
    selfId: viewerPlayerId,
    onlineBoughtText: boughtText,
  };
  void projectedFacts;
  return proj;
}

export function buildSnapshotForViewer(doc: MpDoc, viewerPlayerId: string, now: number): MpSnapshot {
  const mySeat = doc.seats.find((s) => s.playerId === viewerPlayerId)?.seat ?? 0;
  const seatsPublic: MpSeatPublic[] = doc.seats.map((s) => ({
    seat: s.seat,
    playerId: s.playerId,
    nickname: s.nickname || (s.isHuman ? `玩家${s.seat}` : `AI 席位 ${s.seat}`),
    isHuman: s.isHuman,
    occupied: doc.status === 'waiting' ? s.uid !== null : Boolean(doc.game?.players.some((p) => p.id === s.playerId)),
    online: !s.isHuman ? true : isOnlineSeat(s, now),
    isHost: s.playerId === doc.hostPlayerId,
  }));
  const humanSeats = doc.seats.filter((s) => s.isHuman);
  const humanIdSet = new Set(humanSeats.map((s) => s.playerId));
  const readyIds = doc.phaseReady.filter((id) => humanIdSet.has(id));

  const meta: MpOnlineMeta = {
    roomId: doc.roomId,
    code: doc.code,
    venue: doc.venue,
    status: doc.status,
    phase: doc.phase as Phase,
    hostPlayerId: doc.hostPlayerId,
    myPlayerId: viewerPlayerId,
    mySeat,
    isHost: doc.hostUid === doc.seats.find((s) => s.playerId === viewerPlayerId)?.uid,
    roundIndex: doc.roundIndex,
    serverNow: now,
    deadline: doc.phaseDeadline,
    seats: seatsPublic,
    readyCount: readyIds.length,
    humanCount: humanSeats.length,
    iAmReady: readyIds.includes(viewerPlayerId),
  };

  return {
    version: doc.version,
    serverNow: now,
    phase: doc.phase,
    status: doc.status,
    meta,
    game: projectGameForViewer(doc, viewerPlayerId),
  };
}
