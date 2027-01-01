import { useCallback, useEffect, useState } from 'react';
import { VENUES } from '../engine/constants';
import type { MpChallengeDoc, MpLeaderboardItem } from '../online/mpTypes';
import { mpController, useMpUiStore } from '../online/mpController';
import { fmtCompactSigned } from '../utils/format';
import { ModalShell } from './ModalShell';

interface BoardData {
  challenge?: MpChallengeDoc;
  board: MpLeaderboardItem[];
  totalCount?: number;
  myBestNet?: number | null;
  /** 我的真实名次（可能排在展示的前 50 名之外） */
  rank?: number;
}

export function MpChallengeModal() {
  const open = useMpUiStore((s) => s.boardModalOpen);
  const code = useMpUiStore((s) => s.boardCode);
  const busy = useMpUiStore((s) => s.busy);
  const authEmail = useMpUiStore((s) => s.authEmail);

  const [data, setData] = useState<BoardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!code) return;
    setLoading(true);
    setErr(null);
    try {
      const res = await mpController.fetchBoardData(code);
      if (res.ok) setData(res);
      else setErr(res.error ?? '加载排行榜失败');
    } catch (e) {
      setErr(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    if (open && code) void load();
  }, [open, code, load]);

  if (!open || !code) return null;

  const ch = data?.challenge;
  const close = () => useMpUiStore.getState().closeBoardModal();

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label}已复制`);
    } catch {
      setCopied(`${label}：${text}`);
    }
    setTimeout(() => setCopied(null), 3500);
  };

  const inviteUrl = `${window.location.origin}${window.location.pathname}?challenge=${code}`;

  const startPlay = () => {
    if (!ch) return;
    if (!authEmail) {
      close();
      useMpUiStore.getState().openModal();
      useMpUiStore.setState({ error: '请先登录正式账号后再开始轻联机挑战' });
      return;
    }
    void mpController.startChallengeMatch(ch);
  };

  return (
    <ModalShell title="轻联机挑战榜 · 同盲盒比分赛" icon="trophy" onClose={close} wide>
      <div className="mp-modal">
        <div className="mp-ch-head">
          <div>
            <div className="mp-ch-code-row">
              <span className="mp-ch-code">{code}</span>
              {ch ? <span className="chip chip-gold">{ch.kind === 'daily' ? '今日全站官方榜' : '好友挑战码'} · {VENUES[ch.venue].name}</span> : null}
            </div>
            <p className="mp-ch-desc">同一挑战码所有人面对同一盲盒与同一批 AI，各自抽空打一局比净收益；支持多次挑战刷新个人最好成绩。</p>
          </div>
          <div className="mp-btn-row">
            <button type="button" className="ic-pill-btn" onClick={() => void copyText(code, '挑战码')}>复制挑战码</button>
            <button type="button" className="ic-pill-btn" onClick={() => void copyText(inviteUrl, '挑战链接')}>复制链接</button>
          </div>
        </div>
        {copied ? <p className="mp-notice">{copied}</p> : null}
        {err ? <p className="mp-error">{err}</p> : null}

        <div className="mp-board-toolbar">
          <span className="mp-label">
            {loading ? '正在加载…' : `共 ${data?.totalCount ?? 0} 人上榜`}
            {data?.myBestNet !== undefined && data?.myBestNet !== null ? ` · 我的最佳：${fmtCompactSigned(data.myBestNet)}` : ''}
            {data?.rank !== undefined && !(data?.board ?? []).some((r) => r.isMe) ? ` · 我的名次：第 ${data.rank} 名` : ''}
          </span>
          <div className="mp-btn-row">
            <button type="button" className="ic-pill-btn mp-sm-btn" onClick={() => void load()} disabled={loading}>刷新</button>
            <button type="button" className="ic-pill-btn lime" disabled={!ch || busy} onClick={startPlay}>
              {data?.myBestNet !== undefined && data?.myBestNet !== null ? '再次挑战刷分 »' : '开始挑战 »'}
            </button>
          </div>
        </div>

        <div className="mp-board-wrap">
          <table className="mp-board-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>玩家</th>
                <th>净收益</th>
                <th>成交价</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              {(data?.board ?? []).map((row) => (
                <tr key={`${row.rank}-${row.nickname}`} className={row.isMe ? 'is-me' : ''}>
                  <td className={`mp-rank r-${row.rank}`}>#{row.rank}</td>
                  <td>{row.isMe ? `${row.nickname}（我）` : row.nickname}</td>
                  <td className={`mp-net ${row.net > 0 ? 'pos' : row.net < 0 ? 'neg' : ''}`}>{fmtCompactSigned(row.net)}</td>
                  <td>{row.pricePaid > 0 ? `¥${row.pricePaid.toLocaleString('en-US')}` : '—'}</td>
                  <td>{row.winner ? '获拍' : '未获拍'}</td>
                </tr>
              ))}
              {(!data || data.board.length === 0) && !loading ? (
                <tr><td colSpan={5} className="mp-empty-row">还没有成绩上榜，快来抢第 1 名！</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <p className="mp-tip">
          防作弊说明：成绩由服务端按你的操作转录逐帧确定性重放算出真实净收益后入账（伪分与中途退局不计入），同一账号只保留最高净收益。
        </p>
      </div>
    </ModalShell>
  );
}
