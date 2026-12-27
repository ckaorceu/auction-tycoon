import { useState } from 'react';
import { VENUES, VENUE_IDS } from '../engine/constants';
import type { VenueId } from '../engine/types';
import { ModalShell } from './ModalShell';
import { mpController, useMpUiStore } from '../online/mpController';

export function MpQuickMatchModal() {
  const open = useMpUiStore((s) => s.quickMatchOpen);
  const authEmail = useMpUiStore((s) => s.authEmail);
  const nickname = useMpUiStore((s) => s.nickname);
  const busy = useMpUiStore((s) => s.busy);
  const error = useMpUiStore((s) => s.error);
  const [venue, setVenue] = useState<VenueId>('mass');

  if (!open) return null;

  const start = () => {
    if (!authEmail) {
      mpController.pendingQuickMatchVenue = venue;
      useMpUiStore.setState({
        quickMatchOpen: false,
        modalOpen: true,
        notice: '登录正式账号成功后将自动为你开始匹配',
        error: null,
      });
      return;
    }
    const nick = nickname.trim() || authEmail.split('@')[0] || '玩家';
    useMpUiStore.getState().setNickname(nick);
    void mpController.startQuickMatch(venue, nick);
  };

  return (
    <ModalShell title="快速匹配 · 真人自动成团" icon="bolt" onClose={() => useMpUiStore.getState().setQuickMatchOpen(false)}>
      <div className="mp-modal">
        <div className="mp-banner is-online">
          <b>无需房间码，自动寻找同时在线的对手</b>
          <span>满 4 名真人立即开团 · 满 2 名真人等满 3 秒成团 · 最长等待 8 秒，人未满自动 AI 补位直接开打</span>
        </div>

        <div className="mp-venue-pick">
          <span className="mp-label">选择匹配场次</span>
          <div className="mp-venue-btns">
            {VENUE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className={`ic-pill-btn${venue === id ? ' lime' : ''}`}
                onClick={() => setVenue(id)}
              >
                {VENUES[id].name}
              </button>
            ))}
          </div>
        </div>

        {error ? <p className="mp-error">{error}</p> : null}
        {!authEmail ? <p className="mp-tip">匹配真人需要正式账号；未登录状态下点击「开始匹配」会引导你登录并自动入队。</p> : null}

        <ul className="mp-rules-mini">
          <li>匹配成功直接进入 4 人对局，空位已按场次规则补齐 AI。</li>
          <li>对局采用独立联机钱包与胜负分红规则，不影响你的单机赛季和签到奖励。</li>
          <li>掉线后可在本局结束前用原账号重新连接或回房间恢复进度。</li>
        </ul>

        <div className="mp-btn-row mp-center-row">
          <button type="button" className="ic-pill-btn lime mp-big-cta" disabled={busy} onClick={start}>
            <span className="ic-chevs" aria-hidden="true">»</span>开始匹配{VENUES[venue].name}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
