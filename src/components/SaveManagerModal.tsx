import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { HUMAN_ID, PHASE_LABEL, VENUES } from '../engine/constants';
import { useGameStore, saveNow, exportFileName } from '../store/gameStore';
import {
  MANUAL_SLOTS,
  MAX_IMPORT_CHARS,
  readSlotInfo,
  type ManualSlot,
} from '../store/saveSlots';
import { getBrowserStorage } from '../store/storage';
import { fmtMoney, fmtSigned } from '../utils/format';
import { ModalShell } from './ModalShell';

function downloadTextFile(filename: string, text: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function SaveManagerModal() {
  const phase = useGameStore((s) => s.phase);
  const season = useGameStore((s) => s.season);
  const game = useGameStore((s) => s.game);
  const achievements = useGameStore((s) => s.achievements);
  const slotRevision = useGameStore((s) => s.slotRevision);
  const saveToSlot = useGameStore((s) => s.saveToSlot);
  const loadFromSlot = useGameStore((s) => s.loadFromSlot);
  const deleteSaveSlot = useGameStore((s) => s.deleteSaveSlot);
  const exportSaveJsonString = useGameStore((s) => s.exportSaveJsonString);
  const importSaveFromText = useGameStore((s) => s.importSaveFromText);
  const closeModal = useGameStore((s) => s.closeModal);
  const toast = useGameStore((s) => s.toast);

  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (confirmKey === null) return;
    const t = window.setTimeout(() => setConfirmKey(null), 3600);
    return () => window.clearTimeout(t);
  }, [confirmKey]);

  const slots = useMemo(
    () => MANUAL_SLOTS.map((n) => readSlotInfo(getBrowserStorage(), n, Date.now())),
    [slotRevision],
  );

  const human = season.players[HUMAN_ID]!;
  const currentPhaseLabel = PHASE_LABEL[phase] ?? phase;

  function runTwoStep(key: string, action: () => void, needsConfirm = true): void {
    if (needsConfirm && confirmKey !== key) {
      setConfirmKey(key);
      return;
    }
    setConfirmKey(null);
    action();
  }

  function handleExport(): void {
    const ok = downloadTextFile(exportFileName(Date.now()), exportSaveJsonString(Date.now()));
    toast(ok ? '存档文件已导出下载（可在另一台设备导入）' : '当前环境不支持文件下载', ok ? 'gold' : 'danger');
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    if (file.size > MAX_IMPORT_CHARS) {
      setImportError('文件过大（超过 8 MB），不是有效的游戏存档');
      return;
    }
    try {
      const text = await file.text();
      const res = importSaveFromText(text);
      if (!res.ok) setImportError(res.message);
    } catch {
      setImportError('读取文件失败，请重新选择文件');
    }
  }

  return (
    <ModalShell title="存档保存与管理" icon="save" onClose={closeModal} wide>
      <section className="save-auto-card" aria-label="当前进度与自动存档">
        <div className="save-auto-main">
          <div className="save-section-title">
            <b>当前进度 · 自动存档开启中</b>
            <span className="tag-gold">实时写入浏览器</span>
          </div>
          <p className="save-meta">
            阶段：{currentPhaseLabel}
            {game ? ` · ${VENUES[game.venue]?.name ?? game.venue}` : ' · 大厅'}
            {' · '}赛季累计 <b className={human.cumulative >= 0 ? 'pos' : 'neg'}>{fmtSigned(human.cumulative)}</b>
            {' · '}已完成 {season.gamesPlayed}/{season.totalGames} 局
            {' · '}成就 {Object.keys(achievements).length}
          </p>
          <p className="save-tip">刷新或关闭页面后重新打开会自动接着玩。手动槽位适合「备份一套阵容/进度」或防止误操作。</p>
        </div>
        <div className="save-auto-btns">
          <button
            type="button"
            className="btn"
            onClick={() => {
              const ok = saveNow();
              toast(ok ? '已立即写入自动存档' : '写入失败：本地存储不可用', ok ? 'gold' : 'danger');
            }}
          >
            立即写入自动存档
          </button>
          <button type="button" className="btn btn-primary" onClick={handleExport}>
            ⬇ 导出存档文件 (.json)
          </button>
        </div>
      </section>

      <h3 className="save-group-title">手动存档位（共 3 个槽，互相独立）</h3>
      <div className="save-slots-grid">
        {slots.map((info) => (
          <article key={info.slot} className={`save-slot-card${info.hasData ? ' has-data' : ''}`} data-slot={info.slot}>
            <header className="save-slot-head">
              <b>存档位 {info.slot}</b>
              <span className="save-slot-time">{info.hasData && info.summary ? fmtTime(info.summary.savedAt) : '空槽位'}</span>
            </header>
            {info.hasData && info.summary ? (
              <ul className="save-slot-detail">
                <li>
                  <span>阶段</span>
                  <b>
                    {info.summary.phaseLabel}
                    {info.summary.detailLabel ? ` · ${info.summary.detailLabel}` : ''}
                  </b>
                </li>
                <li>
                  <span>赛季累计</span>
                  <b className={info.summary.cumulative >= 0 ? 'pos' : 'neg'}>{fmtMoney(info.summary.cumulative)}</b>
                </li>
                <li>
                  <span>进度</span>
                  <b>
                    {info.summary.gamesText} · {info.summary.venueLabel}
                  </b>
                </li>
                <li>
                  <span>附加</span>
                  <b>
                    成就 {info.summary.achievementsCount} · 连签 {info.summary.checkinStreak}
                  </b>
                </li>
              </ul>
            ) : (
              <p className="save-slot-empty">{info.status === 'corrupt' ? '槽位数据已损坏，可覆盖或删除' : '尚未保存过进度'}</p>
            )}

            <div className="save-slot-btns">
              <button
                type="button"
                className={`btn btn-sm${confirmKey === `save-${info.slot}` ? ' btn-danger' : ' btn-primary'}`}
                onClick={() =>
                  runTwoStep(
                    `save-${info.slot}`,
                    () => {
                      saveToSlot(info.slot as ManualSlot);
                    },
                    info.hasData,
                  )
                }
              >
                {confirmKey === `save-${info.slot}` ? '确认覆盖此槽？' : '保存到此'}
              </button>
              <button
                type="button"
                className={`btn btn-sm${confirmKey === `load-${info.slot}` ? ' btn-danger' : ''}`}
                disabled={!info.hasData}
                onClick={() =>
                  runTwoStep(`load-${info.slot}`, () => {
                    loadFromSlot(info.slot as ManualSlot);
                  })
                }
              >
                {confirmKey === `load-${info.slot}` ? '确认读取？' : '读取'}
              </button>
              <button
                type="button"
                className={`btn btn-sm btn-ghost${confirmKey === `del-${info.slot}` ? ' is-confirming' : ''}`}
                disabled={!info.hasData}
                onClick={() =>
                  runTwoStep(`del-${info.slot}`, () => {
                    deleteSaveSlot(info.slot as ManualSlot);
                  })
                }
              >
                {confirmKey === `del-${info.slot}` ? '确认删除' : '删除'}
              </button>
            </div>
          </article>
        ))}
      </div>

      <section className="save-import-box" aria-label="导入存档文件">
        <div>
          <b>从文件导入存档</b>
          <p className="save-tip">选择之前导出的 .json 文件。导入前会自动校验结构与字段，非法或损坏文件不会覆盖当前进度。</p>
        </div>
        <input
          type="file"
          className="save-file-input"
          accept=".json,application/json"
          aria-label="选择存档 JSON 文件"
          onChange={(e: ChangeEvent<HTMLInputElement>) => void handleImportFile(e)}
        />
        {importError ? (
          <p className="save-error" role="alert">
            导入失败：{importError}
          </p>
        ) : null}
      </section>
    </ModalShell>
  );
}
