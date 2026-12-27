import { fmtBytes } from '../utils/appUpdate';
import { useAppUpdaterStore } from '../hooks/useAppUpdater';
import { ModalShell } from './ModalShell';

/** 安卓应用内更新弹窗：展示版本与更新日志、下载进度、SHA-256 校验与安装权限引导 */
export function UpdateModal() {
  const { manifest, current, modalOpen, status, percent, error, startDownload, cancelDownload, openInstallSettings, installPending, dismiss, ignoreThisVersion } = useAppUpdaterStore();
  if (!modalOpen || !manifest) return null;

  const close = () => {
    if (status === 'downloading') void cancelDownload();
    else dismiss();
  };

  return (
    <ModalShell title="发现新版本" icon="upload" onClose={close}>
      <div className="upd-card">
        <div className="upd-version-row">
          <span>当前 <b>v{current?.versionName ?? '—'}</b>（{current?.versionCode ?? '—'}）</span>
          <span className="upd-arrow">→</span>
          <span className="upd-new">最新 <b>v{manifest.versionName}</b>（{manifest.versionCode}）</span>
        </div>

        {manifest.notes ? (
          <div className="upd-notes">
            <h3>本次更新</h3>
            <pre>{manifest.notes}</pre>
          </div>
        ) : null}

        <div className="upd-meta">
          <span>安装包 {fmtBytes(manifest.size)}</span>
          <span>SHA-256 自动校验</span>
        </div>

        {status === 'downloading' ? (
          <div className="upd-progress">
            <div className="upd-progress-track"><div className="upd-progress-fill" style={{ width: `${percent}%` }} /></div>
            <div className="upd-progress-label">正在下载并校验安装包… <b>{percent}%</b></div>
          </div>
        ) : null}

        {status === 'need_permission' ? (
          <p className="upd-permission">
            安装包已下载并校验通过。安卓要求先允许「安装未知应用」才能覆盖更新，请到系统设置中为本应用开启该权限后返回。
          </p>
        ) : null}

        {status === 'error' && error ? <p className="upd-error">更新失败：{error}</p> : null}

        <div className="upd-actions">
          {status === 'downloading' ? (
            <button type="button" className="btn btn-sm" onClick={() => void cancelDownload()}>取消下载</button>
          ) : status === 'need_permission' ? (
            <>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void openInstallSettings()}>去开启安装权限</button>
              <button type="button" className="btn btn-sm" onClick={() => void installPending()}>已开启，直接安装</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void startDownload()}>
                {status === 'error' ? '重试更新' : '立即更新'}
              </button>
              <button type="button" className="btn btn-sm" onClick={ignoreThisVersion}>忽略此版本</button>
              <button type="button" className="btn btn-sm" onClick={dismiss}>稍后再说</button>
            </>
          )}
        </div>
        <p className="upd-hint">新版沿用相同签名，可直接覆盖安装，游戏进度与自动存档会保留。忽略后仍可在「设置 → 检查更新」中手动更新。</p>
      </div>
    </ModalShell>
  );
}
