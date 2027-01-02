import { describe, expect, it } from 'vitest';
import { HUMAN_ID } from '../engine/constants';
import { createCareerStats, createSeason, seasonWindow } from '../engine/season';
import {
  SAVE_KEY,
  SAVE_VERSION,
  clearSave,
  createDefaultSave,
  loadSave,
  parseSaveString,
  writeSave,
  type StorageLike,
} from './storage';
import type { SaveData } from './types';

const NOW = 1_800_000_000_000;

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('quota exceeded');
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('storage 存档读写与安全恢复', () => {
  it('空存档 / 非法 JSON / 非对象 JSON 都能安全降级', () => {
    expect(parseSaveString(null, NOW)).toEqual({ save: null, status: 'empty' });
    expect(parseSaveString('', NOW)).toEqual({ save: null, status: 'empty' });
    expect(parseSaveString('{oops', NOW)).toEqual({ save: null, status: 'corrupt' });
    expect(parseSaveString('"just a string"', NOW)).toEqual({ save: null, status: 'corrupt' });
    expect(parseSaveString('[1,2,3]', NOW)).toEqual({ save: null, status: 'corrupt' });
    expect(loadSave(null, NOW)).toEqual({ save: null, status: 'empty' });
  });

  it('写入后读取：完整往返，赛季与设置保持不变', () => {
    const storage = new MemoryStorage();
    const save: SaveData = createDefaultSave(NOW);
    save.season = createSeason(3, 123456);
    save.season.players[HUMAN_ID]!.cumulative = 888_000;
    save.season.players[HUMAN_ID]!.wins = 2;
    save.settings = { muted: true, reduceMotion: true, godMode: true };
    save.achievements = { big_win: 111, daily_done: 222 };
    save.best = { cumulative: 2_000_000, seasonId: 2, achievedAt: 99 };
    save.phase = 'MENU';

    expect(writeSave(storage, save)).toBe(true);
    expect(storage.getItem(SAVE_KEY)).not.toBeNull();
    const loaded = loadSave(storage, NOW + 1);
    expect(loaded.status).toBe('ok');
    expect(loaded.save).toEqual(save);
  });

  it('存储写入抛错（如配额不足）时不崩溃并返回 false；清理存档安全', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    expect(writeSave(storage, createDefaultSave(NOW))).toBe(false);
    expect(() => clearSave(storage)).not.toThrow();
    expect(writeSave(null, createDefaultSave(NOW))).toBe(false);
    expect(() => clearSave(null)).not.toThrow();
  });

  it('版本不匹配：安全恢复为全新赛季，同时保留成就 / 最高纪录 / 设置 / 每日记录', () => {
    const raw = {
      version: SAVE_VERSION + 5,
      phase: 'FINAL_AUCTION',
      season: { gamesPlayed: 7, broken: true },
      game: { box: 'garbage' },
      achievements: { big_win: 123, clue_collector: 456, fake_id: 999 },
      best: { cumulative: 9_000_000, seasonId: 4, achievedAt: 12 },
      settings: { muted: true, reduceMotion: true, godMode: true },
      daily: { lastDate: '2026-12-26', lastNet: 300_000, bestNet: 500_000, plays: 3 },
    };
    const norm = parseSaveString(JSON.stringify(raw), NOW);
    expect(norm.status).toBe('recovered');
    const save = norm.save!;
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.phase).toBe('MENU');
    expect(save.game).toBeNull();
    expect(save.season.gamesPlayed).toBe(0);
    expect(save.season.players[HUMAN_ID]!.cumulative).toBe(0);
    expect(save.achievements).toEqual({ big_win: 123, clue_collector: 456 });
    expect(save.best).toEqual({ cumulative: 9_000_000, seasonId: 4, achievedAt: 12 });
    expect(save.settings).toEqual({ muted: true, reduceMotion: true, godMode: true });
    expect(save.daily).toEqual({ lastDate: '2026-12-26', lastNet: 300_000, bestNet: 500_000, plays: 3 });
  });

  it('字段缺失：补齐默认值并标记为已恢复，不抛异常', () => {
    const raw = { version: SAVE_VERSION, phase: 'NOT_A_PHASE', season: { players: { you: { cumulative: 420 } } } };
    const norm = parseSaveString(JSON.stringify(raw), NOW);
    expect(norm.status).toBe('recovered');
    const save = norm.save!;
    expect(save.phase).toBe('MENU');
    expect(save.season.players[HUMAN_ID]!.cumulative).toBe(420);
    expect(save.season.players['nangong']!.cumulative).toBe(0);
    expect(save.season.endsAt).toBeGreaterThan(save.season.startsAt);
    expect(save.settings).toEqual({ muted: false, reduceMotion: false, godMode: false });
    expect(save.achievements).toEqual({});
    expect(save.best).toBeNull();
    expect(save.daily).toEqual({ lastDate: null, lastNet: null, bestNet: null, plays: 0 });
    expect(save.game).toBeNull();
  });

  it('阶段与对局不一致时安全回退：缺对局的 FINAL_AUCTION 回到大厅，坏盲盒丢弃对局', () => {
    const base = createDefaultSave(NOW);
    const noGame = parseSaveString(JSON.stringify({ ...base, phase: 'FINAL_AUCTION', game: null }), NOW);
    expect(noGame.status).toBe('recovered');
    expect(noGame.save!.phase).toBe('MENU');
    expect(noGame.save!.game).toBeNull();

    const badBox = parseSaveString(
      JSON.stringify({
        ...base,
        phase: 'CLUE_PERSONAL',
        game: { venue: 'nouveau', box: { items: [] }, players: [] },
      }),
      NOW,
    );
    expect(badBox.status).toBe('recovered');
    expect(badBox.save!.phase).toBe('MENU');
    expect(badBox.save!.game).toBeNull();

    const badPhase = parseSaveString(JSON.stringify({ ...base, phase: 'CLUE_AUCTION', game: null }), NOW);
    expect(badPhase.save!.phase).toBe('MENU');
  });

  it('时间制赛季：startsAt / endsAt 往返保留，即使已过期也保留原时间窗口待 store 结算', () => {
    const base = createDefaultSave(NOW);
    const win = seasonWindow(NOW);
    const past = { ...base, season: { ...base.season, startsAt: NOW - 30 * 86400000, endsAt: NOW - 23 * 86400000, gamesPlayed: 5 } };
    const parsed = parseSaveString(JSON.stringify(past), NOW);
    expect(parsed.status).toBe('ok');
    expect(parsed.save!.season.startsAt).toBe(past.season.startsAt);
    expect(parsed.save!.season.endsAt).toBe(past.season.endsAt);
    expect(parsed.save!.season.gamesPlayed).toBe(5);
    expect(base.season.startsAt).toBe(win.startsAt);
    expect(base.season.endsAt).toBe(win.endsAt);
  });

  it('旧版 8 局制存档迁移：保留进度与累计，赛季窗口对齐当前自然周', () => {
    const base = createDefaultSave(NOW);
    const win = seasonWindow(NOW);
    const legacySeason: Record<string, unknown> = { ...base.season, gamesPlayed: 3, totalGames: 8, seasonId: 2 };
    delete legacySeason.startsAt;
    delete legacySeason.endsAt;
    (legacySeason.players as Record<string, { cumulative: number }>)[HUMAN_ID]!.cumulative = 777_000;
    const parsed = parseSaveString(JSON.stringify({ ...base, phase: 'MENU', season: legacySeason }), NOW);
    expect(parsed.save!.season.gamesPlayed).toBe(3);
    expect(parsed.save!.season.seasonId).toBe(win.seasonId);
    expect(parsed.save!.season.startsAt).toBe(win.startsAt);
    expect(parsed.save!.season.endsAt).toBe(win.endsAt);
    expect(parsed.save!.season.players[HUMAN_ID]!.cumulative).toBe(777_000);
  });

  it('旧存档缺少 career 时安全补齐；历史总榜数据往返保留并清洗非法字段', () => {
    const base = createDefaultSave(NOW);
    const legacy = { ...base } as Record<string, unknown>;
    delete legacy.career;
    const parsed = parseSaveString(JSON.stringify(legacy), NOW);
    expect(parsed.save!.career).toEqual(createCareerStats());

    const career = {
      lastSeasonId: 7,
      players: {
        you: { cumulative: 1_250_000, seasons: 3, titles: 1, wins: 4, gamesPlayed: 9 },
        kafka: { cumulative: -400_000, seasons: 3, titles: 2, wins: 2, gamesPlayed: 9, hacked: 1 },
        nangong: { cumulative: 'bad', seasons: -2, titles: 1.9, wins: 0, gamesPlayed: 3 },
        ghost: { cumulative: 9_999_999, seasons: 9, titles: 9, wins: 9, gamesPlayed: 9 },
      },
    };
    const round = parseSaveString(JSON.stringify({ ...base, career }), NOW);
    const c = round.save!.career;
    expect(c.lastSeasonId).toBe(7);
    expect(c.players.you).toEqual({ cumulative: 1_250_000, seasons: 3, titles: 1, wins: 4, gamesPlayed: 9 });
    expect(c.players.kafka).toEqual({ cumulative: -400_000, seasons: 3, titles: 2, wins: 2, gamesPlayed: 9 });
    expect(c.players.nangong).toEqual({ cumulative: 0, seasons: 0, titles: 1, wins: 0, gamesPlayed: 3 });
    expect(c.players.ghost).toBeUndefined();
  });

  it('旧版已结算（SEASON_END）存档迁移：保留原赛季数据作为已结束赛季展示，不丢历史战绩', () => {
    const base = createDefaultSave(NOW);
    const legacySeason: Record<string, unknown> = { ...base.season, gamesPlayed: 8, totalGames: 8, seasonId: 2 };
    delete legacySeason.startsAt;
    delete legacySeason.endsAt;
    const parsed = parseSaveString(JSON.stringify({ ...base, phase: 'SEASON_END', season: legacySeason }), NOW);
    expect(parsed.save!.phase).toBe('SEASON_END');
    expect(parsed.save!.season.seasonId).toBe(2);
    expect(parsed.save!.season.gamesPlayed).toBe(8);
    expect(parsed.save!.season.endsAt).toBeLessThan(NOW);
  });

  it('旧存档缺少 subsidy / honors 时安全补齐；新字段往返保留', () => {
    const base = createDefaultSave(NOW);
    const legacy = { ...base, season: { ...base.season }, honors: undefined };
    delete (legacy.season as Record<string, unknown>).subsidy;
    delete (legacy as Record<string, unknown>).honors;
    const parsed = parseSaveString(JSON.stringify(legacy), NOW);
    expect(parsed.save!.season.subsidy).toBe(0);
    expect(parsed.save!.honors).toEqual({ seasonsPlayed: 0, championships: 0, championSeasons: [] });

    const withData = parseSaveString(
      JSON.stringify({
        ...base,
        season: { ...base.season, subsidy: 120_000 },
        honors: { seasonsPlayed: 4, championships: 2, championSeasons: [1, 3] },
      }),
      NOW,
    );
    expect(withData.save!.season.subsidy).toBe(120_000);
    expect(withData.save!.honors.championSeasons).toEqual([1, 3]);
  });
});
