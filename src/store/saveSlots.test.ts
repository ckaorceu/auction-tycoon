import { describe, expect, it } from 'vitest';
import { createDefaultSave } from './storage';
import { SAVE_KEY } from './storage';
import {
  MANUAL_SLOTS,
  MAX_IMPORT_CHARS,
  exportFileName,
  isManualSlot,
  parseImportedSave,
  readSlotInfo,
  readSlotSave,
  removeSlotSave,
  serializeSaveJson,
  slotStorageKey,
  summarizeSave,
  writeSlotSave,
} from './saveSlots';
import type { StorageLike } from './storage';
import { useGameStore } from './gameStore';
import type { SaveData } from './types';
import { HUMAN_ID } from '../engine/constants';
import { defaultCheckin, performCheckin } from '../engine/checkin';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem(k) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k, v) {
      map.set(k, v);
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function makeSave(mutator?: (s: SaveData) => void): SaveData {
  const s = createDefaultSave(1_766_800_000_000);
  s.season.players[HUMAN_ID]!.cumulative = 1_250_000;
  const ci = performCheckin(defaultCheckin(), '2026-12-25');
  if (ci.ok) s.checkin = ci.state;
  mutator?.(s);
  return s;
}

describe('saveSlots 多槽位存档与导入导出', () => {
  it('手动槽位键彼此独立且与自动存档键不同；非法槽位号安全拒绝', () => {
    const keys = MANUAL_SLOTS.map((s) => slotStorageKey(s));
    expect(new Set(keys).size).toBe(3);
    expect(keys).not.toContain(SAVE_KEY);
    expect(isManualSlot(1)).toBe(true);
    expect(isManualSlot(0)).toBe(false);
    expect(isManualSlot(4)).toBe(false);

    const st = memoryStorage({ [SAVE_KEY]: 'AUTOSAVE_RAW' });
    expect(writeSlotSave(st, 1, makeSave())).toBe(true);
    expect(st.getItem(SAVE_KEY)).toBe('AUTOSAVE_RAW');
    expect(writeSlotSave(st, 9 as 1, makeSave())).toBe(false);
  });

  it('写入与读取槽位可完整往返，摘要包含中文阶段、累计与签到信息', () => {
    const st = memoryStorage();
    const save = makeSave();
    expect(writeSlotSave(st, 2, save)).toBe(true);
    const { save: loaded, status } = readSlotSave(st, 2, Date.now());
    expect(status).toBe('ok');
    expect(loaded).toEqual(save);

    const info = readSlotInfo(st, 2, Date.now());
    expect(info.hasData).toBe(true);
    expect(info.summary?.phaseLabel).toBe('大厅');
    expect(info.summary?.cumulative).toBe(1_250_000);
    expect(info.summary?.checkinStreak).toBe(1);
    expect(summarizeSave(save).gamesText).toBe('0 / 8 局');
  });

  it('空槽位与损坏 JSON：不抛异常，不影响其他槽位', () => {
    const st = memoryStorage({ [slotStorageKey(2)]: '{not valid json' });
    const s1 = makeSave();
    writeSlotSave(st, 1, s1);
    expect(readSlotSave(st, 3, 1).status).toBe('empty');
    expect(readSlotInfo(st, 3, 1).hasData).toBe(false);
    const bad = readSlotSave(st, 2, 1);
    expect(bad.save).toBeNull();
    expect(bad.status).toBe('corrupt');
    expect(readSlotSave(st, 1, 1).save?.season).toEqual(s1.season);
  });

  it('槽位中缺字段或版本不匹配：经 normalizeSave 安全恢复而非崩溃', () => {
    const base = makeSave((s) => {
      (s as unknown as Record<string, unknown>).game = 'corrupted-game';
      s.phase = 'CLUE_PERSONAL';
      s.checkin = { lastDate: 'bad-date', streak: -5, totalDays: 0 } as SaveData['checkin'];
    });
    const st = memoryStorage({ [slotStorageKey(1)]: JSON.stringify(base) });
    const r1 = readSlotSave(st, 1, 1_766_800_000_000);
    expect(r1.save).not.toBeNull();
    expect(r1.save?.phase).toBe('MENU');
    expect(r1.save?.game).toBeNull();
    expect(r1.save?.checkin).toEqual(defaultCheckin());

    const vOld = { ...makeSave(), version: 999 };
    st.setItem(slotStorageKey(2), JSON.stringify(vOld));
    const r2 = readSlotSave(st, 2, Date.now());
    expect(r2.status).toBe('recovered');
    expect(r2.save?.achievements).toEqual(vOld.achievements);
    expect(r2.save?.checkin.streak).toBe(1);
  });

  it('导入校验拒绝：空串、坏 JSON、数组、{}、缺少 players 的假存档、超大文件', () => {
    const tooLong = 'a'.repeat(MAX_IMPORT_CHARS + 1);
    for (const bad of ['', '   ', '{bad', '[]', '{}', '{"version":1}', '{"version":1,"phase":"MENU","season":{}}', tooLong]) {
      const r = parseImportedSave(bad, Date.now());
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
  });

  it('导出 JSON 可无损导入，并生成可读文件名', () => {
    const save = makeSave((s) => {
      s.achievements['first_profit'] = 1_700_000_000_000;
    });
    const text = serializeSaveJson(save);
    const res = parseImportedSave(text, Date.now());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.save).toEqual(save);
      expect(res.recovered).toBe(false);
    }
    expect(exportFileName(new Date(2026, 11, 26, 9, 5).getTime())).toBe('auction-tycoon-save-20261226-0905.json');
  });

  it('删除槽位只删除指定槽位；本地存储写入抛错时 writeSlotSave 返回 false 而不抛出', () => {
    const st = memoryStorage();
    writeSlotSave(st, 1, makeSave());
    writeSlotSave(st, 2, makeSave());
    expect(removeSlotSave(st, 1)).toBe(true);
    expect(readSlotSave(st, 1, 1).save).toBeNull();
    expect(readSlotSave(st, 2, 1).save).not.toBeNull();

    const failing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(writeSlotSave(failing, 1, makeSave())).toBe(false);
    expect(removeSlotSave(failing, 1)).toBe(false);
  });
});

describe('store 集成：签到与多槽位动作', () => {
  function setupStore(mutator?: (s: SaveData) => void) {
    const save = createDefaultSave(1_700_000_000_000);
    mutator?.(save);
    useGameStore.getState().bootstrapFromSave(save);
    return save;
  }

  it('checkInNow：大厅签到把奖励加到赛季累计；重复签到与对局中签到均被拒绝', () => {
    setupStore();
    expect(useGameStore.getState().checkInNow('2026-12-26')).toBe(true);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(20_000);
    expect(useGameStore.getState().checkin.streak).toBe(1);
    // 重复签到失败且不加分
    expect(useGameStore.getState().checkInNow('2026-12-26')).toBe(false);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(20_000);

    // 进入对局匹配阶段后不可签到
    useGameStore.getState().selectVenue('mass');
    expect(useGameStore.getState().phase).not.toBe('MENU');
    const cumBefore = useGameStore.getState().season.players[HUMAN_ID]!.cumulative;
    expect(useGameStore.getState().checkInNow('2026-12-27')).toBe(false);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(cumBefore);
  });

  it('saveToSlot → 进度变化 → loadFromSlot：完整恢复旧进度、关闭弹窗、清掉过期倒计时并更新 revision', () => {
    setupStore((s) => {
      s.season.players[HUMAN_ID]!.cumulative = 2_000_000;
      const ci = performCheckin(defaultCheckin(), '2026-12-20');
      if (ci.ok) s.checkin = ci.state;
    });
    const st = memoryStorage();
    expect(useGameStore.getState().saveToSlot(1, st)).toBe(true);
    const revAfterSave = useGameStore.getState().slotRevision;

    // 当前进度继续往前走，再打开签到弹窗
    useGameStore.setState((s) => ({
      season: { ...s.season, players: { ...s.season.players, [HUMAN_ID]: { ...s.season.players[HUMAN_ID]!, cumulative: 9_999_999 } } },
    }));
    useGameStore.getState().openModal('checkin');
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(9_999_999);

    expect(useGameStore.getState().loadFromSlot(1, st)).toBe(true);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(2_000_000);
    expect(useGameStore.getState().checkin.streak).toBe(1);
    expect(useGameStore.getState().modal).toBeNull();
    expect(useGameStore.getState().slotRevision).toBeGreaterThan(revAfterSave);

    // 空槽位读取失败且不改变现有进度
    expect(useGameStore.getState().loadFromSlot(2, st)).toBe(false);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(2_000_000);
  });

  it('importSaveFromText：非法文本完全不改动当前状态（引用不变），合法文本完整覆盖', () => {
    const initial = setupStore((s) => {
      s.season.players[HUMAN_ID]!.cumulative = 888_888;
    });
    const beforeRef = useGameStore.getState().season;
    const bad = useGameStore.getState().importSaveFromText('{"foo":"bar"}');
    expect(bad.ok).toBe(false);
    expect(useGameStore.getState().season).toBe(beforeRef);

    const other = makeSave((s) => {
      s.season.players[HUMAN_ID]!.cumulative = 3_333_333;
      s.achievements = { first_profit: 123456 };
    });
    const good = useGameStore.getState().importSaveFromText(serializeSaveJson(other));
    expect(good.ok).toBe(true);
    expect(useGameStore.getState().season.players[HUMAN_ID]!.cumulative).toBe(3_333_333);
    expect(useGameStore.getState().achievements).toEqual({ first_profit: 123456 });
    expect(useGameStore.getState().modal).toBeNull();
    void initial;
  });

  it('deleteSaveSlot 清空指定槽位', () => {
    setupStore();
    const st = memoryStorage();
    useGameStore.getState().saveToSlot(3, st);
    expect(readSlotSave(st, 3, 1).save).not.toBeNull();
    expect(useGameStore.getState().deleteSaveSlot(3, st)).toBe(true);
    expect(readSlotSave(st, 3, 1).save).toBeNull();
  });
});
