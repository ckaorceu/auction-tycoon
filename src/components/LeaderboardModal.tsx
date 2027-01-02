import { HUMAN_ID, PERSONAS, PERSON_NAME_BY_ID } from '../engine/constants';
import { ALL_SEASON_IDS, rankCareerPlayers, rankSeasonPlayers } from '../engine/season';
import type { PersonaId, PlayerId } from '../engine/types';
import { useGameStore } from '../store/gameStore';
import { fmtSigned } from '../utils/format';
import { Avatar } from './Avatar';
import { ModalShell } from './ModalShell';

function close(): void {
  useGameStore.getState().closeModal();
}

function signClass(v: number): string {
  return v > 0 ? ' pos' : v < 0 ? ' neg' : '';
}

function PlayerIdentity({ id, isHuman }: { id: PlayerId; isHuman: boolean }) {
  return isHuman ? (
    <b>
      你<em>YOU</em>
    </b>
  ) : (
    <b>{PERSON_NAME_BY_ID[id] ?? id}</b>
  );
}

/** 硬币累积排行榜：本赛季累计实时榜 + 跨赛季历史总榜 */
export function LeaderboardModal() {
  const season = useGameStore((s) => s.season);
  const career = useGameStore((s) => s.career);
  const best = useGameStore((s) => s.best);
  const honors = useGameStore((s) => s.honors);

  const seasonRank = rankSeasonPlayers(season.players);
  const careerRank = rankCareerPlayers(career);
  const settledSeasons = Math.max(0, ...ALL_SEASON_IDS.map((id) => career.players[id]?.seasons ?? 0));
  const humanCareer = career.players[HUMAN_ID];
  const seasonPos = seasonRank.indexOf(HUMAN_ID) + 1;
  const careerPos = careerRank.indexOf(HUMAN_ID) + 1;

  return (
    <ModalShell title="硬币累积排行榜" icon="trophy" onClose={close} wide>
      <p className="ic-lb-note">
        本赛季榜按本周累计硬币实时排序；历史总榜在每周一 00:00 赛季结算后把整季累计硬币累加进来，跨赛季保留（重置存档会清空）。
      </p>

      <section className="ic-lb-section" aria-label="本赛季累计硬币榜">
        <div className="ic-lb-head">
          <h3>本赛季 · 第 {season.seasonId} 赛季</h3>
          <span>实时 · 每周一 00:00 重置 · 你排第 {seasonPos} 名</span>
        </div>
        <ol className="ic-lb-list">
          {seasonRank.map((id, i) => {
            const sp = season.players[id];
            if (!sp) return null;
            const isYou = sp.isHuman;
            const persona = sp.persona;
            return (
              <li key={id} className={`ic-lb-row${isYou ? ' is-you' : ''}${i === 0 ? ' is-first' : ''}`}>
                <span className={`ic-lb-rank r${i + 1}`}>{i + 1}</span>
                <Avatar persona={persona} size={30} />
                <div className="ic-lb-who">
                  <PlayerIdentity id={id} isHuman={isYou} />
                  <small>
                    {isYou ? '玩家 · 本周赛季' : `${PERSONAS[persona as PersonaId].typeLabel} · ${PERSONAS[persona as PersonaId].name}`}
                  </small>
                </div>
                <div className="ic-lb-right">
                  <b className={signClass(sp.cumulative)}>{fmtSigned(sp.cumulative)}</b>
                  <small>
                    胜 {sp.wins} / {sp.gamesPlayed} 局
                  </small>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="ic-lb-section" aria-label="历史累计硬币总榜">
        <div className="ic-lb-head">
          <h3>历史累计总榜</h3>
          <span>
            已结算 {settledSeasons} 季 · 按累计硬币排序{settledSeasons > 0 ? ` · 你排第 ${careerPos} 名` : ''}
          </span>
        </div>
        {settledSeasons === 0 ? (
          <p className="ic-lb-empty">
            还没有已结算的赛季。本周赛季结算后，5 位玩家的整季累计硬币会正式计入历史总榜，之后每周持续累加。
          </p>
        ) : (
          <ol className="ic-lb-list">
            {careerRank.map((id, i) => {
              const entry = career.players[id];
              if (!entry) return null;
              const isYou = id === HUMAN_ID;
              const persona = isYou ? 'human' : (id as PersonaId);
              const seasonNow = season.players[id]?.cumulative ?? 0;
              return (
                <li key={id} className={`ic-lb-row is-career${isYou ? ' is-you' : ''}${i === 0 ? ' is-first' : ''}`}>
                  <span className={`ic-lb-rank r${i + 1}`}>{i + 1}</span>
                  <Avatar persona={persona} size={30} />
                  <div className="ic-lb-who">
                    <PlayerIdentity id={id} isHuman={isYou} />
                    <small>
                      {entry.seasons} 季 · {entry.titles} 冠 · 胜 {entry.wins} / {entry.gamesPlayed} 局
                    </small>
                  </div>
                  <div className="ic-lb-right">
                    <b className={signClass(entry.cumulative)}>{fmtSigned(entry.cumulative)}</b>
                    <small>
                      本赛季 {fmtSigned(seasonNow)}
                    </small>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="ic-lb-summary">
        <div className="ic-lb-sum-cell">
          <span>我的历史总累计</span>
          <b className={signClass(humanCareer?.cumulative ?? 0)}>{fmtSigned(humanCareer?.cumulative ?? 0)}</b>
        </div>
        <div className="ic-lb-sum-cell">
          <span>历史最高单季累计</span>
          <b>{best ? fmtSigned(best.cumulative) : '—'}</b>
        </div>
        <div className="ic-lb-sum-cell">
          <span>历史夺冠 · 参赛赛季</span>
          <b>
            {honors.championships} 冠 · {humanCareer?.seasons ?? 0} 季
          </b>
        </div>
      </div>
    </ModalShell>
  );
}
