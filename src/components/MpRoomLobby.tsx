import { useState } from 'react';
import { motion } from 'framer-motion';
import { VENUES } from '../engine/constants';
import { useGameStore } from '../store/gameStore';
import { mpController, useMpUiStore } from '../online/mpController';
import { useCompactLandscape } from '../hooks/useCompactLandscape';
import { BackArrowIcon, CoinIcon } from './IndustrialBits';

export function MpRoomLobby() {
  const meta = useGameStore((s) => s.onlineMeta);
  const serverMode = useMpUiStore((s) => s.serverMode);
  const busy = useMpUiStore((s) => s.busy);
  const compact = useCompactLandscape();
  const [copied, setCopied] = useState<string>('');

  if (!meta) return null;
  const venue = VENUES[meta.venue];

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label}已复制`);
    } catch {
      // 非安全上下文剪贴板不可用时展示文本供长按全选复制
      setCopied(`${label}：${text}`);
    }
    setTimeout(() => setCopied(''), 4000);
  };

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${meta.code}`;

  return (
    <motion.main
      className="screen mp-room-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <header className="ic-topbar ic-menu-top">
        <div className="ic-tb-left">
          <button
            type="button"
            className="ic-back-btn"
            onClick={() => void mpController.leaveCurrentRoom()}
            aria-label="离开联机房间"
            title="离开房间"
          >
            <BackArrowIcon />
          </button>
          <h1 className="mp-room-title">联机等待室 · {venue.name}</h1>
          <span className={`ic-top-pill${serverMode === 'local-demo' ? ' mp-demo-pill' : ''}`}>
            {serverMode === 'supabase' ? '正式服务器' : '本地演示 · 多标签互测'}
          </span>
        </div>
        <div className="ic-tb-right">
          <span className="ic-top-pill"><CoinIcon size={13} /> 联机独立钱包（不动单机赛季）</span>
        </div>
      </header>

      <div className="mp-room-body">
        <div className="ic-chassis mp-code-panel">
          <div className="mp-code-left">
            <span className="mp-label">好友输入此房间码加入</span>
            <b className="mp-code-big">{meta.code}</b>
          </div>
          <div className="mp-code-actions">
            <button type="button" className="ic-pill-btn lime" onClick={() => void copyText(meta.code, '房间码')}>复制房间码</button>
            <button type="button" className="ic-pill-btn" onClick={() => void copyText(inviteUrl, '邀请链接')}>复制邀请链接</button>
          </div>
          {copied ? <p className="mp-copy-tip">{copied}</p> : null}
        </div>

        <section className="mp-seats-grid" aria-label="房间四个座位">
          {meta.seats.map((s) => {
            const isMe = s.playerId === meta.myPlayerId;
            return (
              <div key={s.seat} className={`mp-seat-card${s.occupied ? ' is-filled' : ' is-empty'}${isMe ? ' is-me' : ''}`}>
                <div className="mp-seat-top">
                  <span className="mp-seat-pos">{s.seat}P</span>
                  {s.isHost && s.occupied ? <span className="mp-host-tag">房主</span> : null}
                  {isMe ? <span className="mp-me-tag">我</span> : null}
                </div>
                <div className="mp-seat-ava">
                  {s.occupied ? (s.isHuman ? s.nickname.slice(0, 1) : 'AI') : '—'}
                </div>
                <b className="mp-seat-name">{s.occupied ? s.nickname : '等待玩家加入'}</b>
                <span className={`mp-seat-status${s.online ? ' is-on' : ' is-off'}`}>
                  {s.occupied ? (s.isHuman ? (s.online ? '● 真人 · 在线' : '○ 真人 · 离线托管') : 'AI 席位') : '开局自动补 AI'}
                </span>
              </div>
            );
          })}
        </section>

        <p className="mp-room-rule-line">
          房主 {meta.isHost ? '是你' : '已就位'} · 当前真人 {meta.humanCount} / 4 人 · 房主点击开始后即可开局，空位自动补 AI
        </p>
      </div>

      <footer className="ic-menu-dock">
        <div className="ic-dock-left">
          <button type="button" className="ic-pill-btn" onClick={() => void mpController.leaveCurrentRoom()}>
            离开房间
          </button>
          {!compact ? <span className="mp-dock-note">私线索仅本人可见；掉线重连请使用同一账号点击原房间码</span> : null}
        </div>
        <div className="ic-dock-right">
          {meta.isHost ? (
            <button
              type="button"
              className="ic-pill-btn lime ic-menu-cta"
              disabled={busy}
              onClick={() => void mpController.startMatch()}
            >
              <span className="ic-chevs" aria-hidden="true">»</span>
              开始拍卖（AI 补空位）
            </button>
          ) : (
            <span className="mp-wait-host">等待房主开始拍卖…</span>
          )}
        </div>
      </footer>
    </motion.main>
  );
}
