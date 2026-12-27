import { useEffect, useState } from 'react';
import type { VenueId } from '../engine/types';
import { VENUES, VENUE_IDS } from '../engine/constants';
import { useMpUiStore, mpController } from '../online/mpController';
import { ModalShell } from './ModalShell';
import { LockIcon } from './IndustrialBits';

export function OnlineAuthModal() {
  const modalOpen = useMpUiStore((s) => s.modalOpen);
  const serverMode = useMpUiStore((s) => s.serverMode);
  const authEmail = useMpUiStore((s) => s.authEmail);
  const nickname = useMpUiStore((s) => s.nickname);
  const busy = useMpUiStore((s) => s.busy);
  const error = useMpUiStore((s) => s.error);
  const notice = useMpUiStore((s) => s.notice);
  const pendingInviteCode = useMpUiStore((s) => s.pendingInviteCode);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [codeInput, setCodeInput] = useState(pendingInviteCode ?? '');
  const [chalInput, setChalInput] = useState('');
  const [venue, setVenue] = useState<VenueId>('mass');
  const close = () => useMpUiStore.getState().closeModal();

  useEffect(() => {
    if (pendingInviteCode) setCodeInput(pendingInviteCode);
  }, [pendingInviteCode]);

  if (!modalOpen) return null;

  const suggestNick = () => {
    const saved = useMpUiStore.getState().nickname;
    if (saved.trim()) return saved.trim();
    const def = authEmail ? authEmail.split('@')[0]! : '牌手';
    return def.slice(0, 10);
  };

  return (
    <ModalShell title="联机房间 · 真人 4 人同场竞拍" icon="globe" onClose={close} wide>
      <div className="mp-modal">
        {serverMode === 'supabase' ? (
          <div className="mp-banner is-online">
            <b>已连接正式联机服务器</b>
            <span>权威服务端裁决 · 私线索不下发他人 · 正式账号鉴权</span>
          </div>
        ) : (
          <div className="mp-banner is-demo">
            <b>未配置联机服务器 · 当前为「本地多标签演示模式」</b>
            <span>
              无需密钥即可体验完整联机逻辑：在同一浏览器开多个标签页，分别用不同邮箱登录本地身份、输入同一房间码即可互测真人同房、抢拍与竞价。跨设备/公网联机需部署 Supabase 项目后配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY。
            </span>
          </div>
        )}

        {!authEmail ? (
          <section className="mp-auth-box" aria-label="正式账号登录">
            <div className="mp-auth-head">
              <b><LockIcon size={12} /> 正式账号登录</b>
              <span>联机仅限邮箱+密码正式账号，匿名游客不可加入</span>
            </div>
            <div className="mp-auth-grid">
              <label className="mp-field">
                <span>邮箱</span>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label="联机邮箱"
                />
              </label>
              <label className="mp-field">
                <span>密码（至少 6 位）</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label="联机密码"
                />
              </label>
            </div>
            <div className="mp-btn-row">
              <button type="button" className="ic-pill-btn lime" disabled={busy} onClick={() => void mpController.signIn(email, password)}>
                {busy ? '处理中…' : '登录'}
              </button>
              <button type="button" className="ic-pill-btn" disabled={busy} onClick={() => void mpController.signUp(email, password)}>
                注册新账号
              </button>
            </div>
            {serverMode === 'local-demo' && (
              <p className="mp-tip">本地演示提示：账号仅用于区分标签页玩家身份，密码不会发往任何服务器；不同标签页填不同邮箱即可扮演不同真人。</p>
            )}
          </section>
        ) : (
          <section className="mp-lobby-box" aria-label="创建或加入房间">
            <div className="mp-account-bar">
              <span>当前账号：<b>{authEmail}</b></span>
              <button type="button" className="ic-pill-btn mp-sm-btn" onClick={() => void mpController.signOut()}>退出账号</button>
            </div>

            <label className="mp-field mp-nick-field">
              <span>本局昵称（其它玩家可见）</span>
              <input
                type="text"
                maxLength={12}
                value={nickname}
                placeholder="输入你的昵称"
                onChange={(e) => useMpUiStore.getState().setNickname(e.target.value)}
                aria-label="联机昵称"
              />
            </label>

            <div className="mp-venue-pick">
              <span className="mp-label">选择场次（创建房间时生效）</span>
              <div className="mp-venue-btns">
                {VENUE_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`ic-pill-btn${venue === id ? ' lime' : ''}`}
                    onClick={() => setVenue(id)}
                  >
                    {VENUES[id].name} · 入场费 {(VENUES[id].entryFee / 10000)}万
                  </button>
                ))}
              </div>
            </div>

            {pendingInviteCode ? <p className="mp-notice">已通过邀请链接填入房间码：{pendingInviteCode}</p> : null}
            {error ? <p className="mp-error" role="alert">{error}</p> : null}
            {notice ? <p className="mp-notice">{notice}</p> : null}

            <div className="mp-light-box">
              <div className="mp-light-head">
                <b>轻联机 · 挑战码异步比分赛</b>
                <button type="button" className="ic-pill-btn lime mp-sm-btn" onClick={() => useMpUiStore.getState().setQuickMatchOpen(true)}>
                  去快速匹配 »
                </button>
              </div>
              <div className="mp-btn-row">
                <button type="button" className="ic-pill-btn" disabled={busy} onClick={() => void mpController.createFriendChallenge(venue)}>
                  创建挑战码（{VENUES[venue].name}）
                </button>
                <button type="button" className="ic-pill-btn" onClick={() => void mpController.openDailyChallenge()}>
                  今日全站挑战榜
                </button>
              </div>
              <div className="mp-chal-join-row">
                <input
                  type="text"
                  className="mp-code-input is-plain"
                  placeholder="输入挑战码或粘贴挑战链接"
                  value={chalInput}
                  onChange={(e) => setChalInput(e.target.value)}
                  aria-label="输入挑战码"
                />
                <button
                  type="button"
                  className="ic-pill-btn lime"
                  disabled={!chalInput.trim()}
                  onClick={() => {
                    void mpController.findChallengeAndOpen(chalInput).then((r) => {
                      if (!r.ok) useMpUiStore.setState({ error: r.error ?? '挑战码无效' });
                    });
                  }}
                >
                  加入
                </button>
              </div>
            </div>

            <div className="mp-split-actions">
              <div className="mp-act-card">
                <b>创建新房间</b>
                <p>你是房主；好友可用房间码或邀请链接加入，空位开局时自动补 AI。</p>
                <button
                  type="button"
                  className="ic-pill-btn lime"
                  disabled={busy}
                  onClick={() => void mpController.createRoom(venue, suggestNick())}
                >
                  {busy ? '正在连接…' : `创建${VENUES[venue].name}房间 »`}
                </button>
              </div>
              <div className="mp-act-card">
                <b>加入好友房间</b>
                <input
                  type="text"
                  className="mp-code-input"
                  maxLength={6}
                  placeholder="6 位房间码"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))}
                  aria-label="输入房间码"
                />
                <button
                  type="button"
                  className="ic-pill-btn lime"
                  disabled={busy || codeInput.length !== 6}
                  onClick={() => void mpController.joinRoom(codeInput, suggestNick())}
                >
                  加入房间 »
                </button>
              </div>
            </div>
          </section>
        )}

        {!authEmail && (error || notice) ? (
          <div className="mp-msg-block">
            {error ? <p className="mp-error" role="alert">{error}</p> : null}
            {notice ? <p className="mp-notice">{notice}</p> : null}
          </div>
        ) : null}

        <ul className="mp-rules-mini">
          <li><b>独立钱包：</b>联机按场次发放起始本金，输赢不影响单机赛季累计与每日签到奖励。</li>
          <li><b>公平同步：</b>个人线索买下后直接行内揭示；全员就绪或倒计时结束自动进入共享公示；超时玩家由系统跳过，不替真人乱花钱。</li>
          <li><b>重连与重开：</b>刷新页面后自动重连并回到原座位（无需重输房间码）；1 局结算后房主可发起「再来一局」。</li>
        </ul>
      </div>
    </ModalShell>
  );
}
