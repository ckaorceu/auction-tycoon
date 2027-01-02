import { useEffect, useState } from 'react';
import {
  ANDROID_FALLBACK_CNB_URL,
  ANDROID_FALLBACK_GITHUB_URL,
  ANDROID_FALLBACK_SITE_URL,
} from '../utils/androidPromo';
import { fetchManifest, fmtBytes, isValidManifest, resolveManifestUrl, type AppVersionManifest } from '../utils/appUpdate';
import { useGameStore } from '../store/gameStore';
import { ModalShell } from './ModalShell';

function close(): void {
  useGameStore.getState().closeModal();
}

const FEATURES = [
  ['系统级横屏全屏', '锁定横屏并沉浸全屏，告别浏览器地址栏与误触返回'],
  ['原生壳本地加载', '安装包内置页面与素材，启动更快、弱网也能进入'],
  ['应用内一键更新', '发现新版本后下载并校验 SHA-256，同签名覆盖安装保留进度'],
  ['免费 · 无广告', '安装包约 7 MB，Android 7.0 及以上即可安装'],
];

/** 网页版「推荐下载安卓版」弹窗：展示版本信息、安装包优势与多下载源 */
export function DownloadModal() {
  const [manifest, setManifest] = useState<AppVersionManifest | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const base = (import.meta.env.BASE_URL ?? '/') || '/';
    fetchManifest(resolveManifestUrl(false, base))
      .then((m) => {
        if (!cancelled && isValidManifest(m)) setManifest(m);
      })
      .catch(() => {
        /* 清单拉取失败：回退到内置下载源，不阻塞下载 */
      })
      .finally(() => {
        if (!cancelled) setChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const siteUrl = manifest?.apkSiteUrl ?? ANDROID_FALLBACK_SITE_URL;
  const cnbUrl = manifest?.apkUrl ?? ANDROID_FALLBACK_CNB_URL;
  const githubUrl = manifest?.apkMirrorUrl ?? ANDROID_FALLBACK_GITHUB_URL;
  const mirrors: Array<{ label: string; url: string }> = [
    { label: '站点直链', url: siteUrl },
    { label: 'CNB 国内源', url: cnbUrl },
    { label: 'GitHub 备用', url: githubUrl },
  ];

  return (
    <ModalShell title="推荐下载安卓版" icon="upload" onClose={close}>
      <div className="ic-dl-hero">
        <span className="ic-dl-badge" aria-hidden="true">APK</span>
        <div>
          <h3>手机上玩，装安卓版更顺手</h3>
          <p>网页版可以直接玩；如果你用的是安卓手机，推荐安装官方安卓版，横屏沉浸、启动更快。</p>
        </div>
      </div>

      <div className="ic-dl-meta">
        {manifest ? (
          <>
            <span>最新版 <b>v{manifest.versionName}</b></span>
            <span>安装包 <b>{fmtBytes(manifest.size) || '约 7 MB'}</b></span>
            <span>Android <b>7.0+</b></span>
          </>
        ) : (
          <span>{checked ? '最新版本 · Android 7.0+' : '正在获取最新版本信息…'}</span>
        )}
      </div>

      <ul className="ic-dl-features">
        {FEATURES.map(([title, desc]) => (
          <li key={title}>
            <span className="ic-dl-check" aria-hidden="true">✓</span>
            <div>
              <b>{title}</b>
              <small>{desc}</small>
            </div>
          </li>
        ))}
      </ul>

      <div className="ic-dl-actions">
        <a className="btn btn-primary ic-dl-main" href={siteUrl} download>
          下载安卓版 APK
        </a>
        <button type="button" className="btn ic-dl-ghost" onClick={close}>
          继续使用网页版
        </button>
      </div>

      <div className="ic-dl-mirrors">
        <span>下载源：</span>
        {mirrors.map((m) => (
          <a key={m.label} href={m.url} rel="noopener noreferrer">
            {m.label}
          </a>
        ))}
      </div>

      {manifest?.sha256 ? (
        <p className="ic-dl-sha" title={manifest.sha256}>
          SHA-256：{manifest.sha256.slice(0, 16)}…{manifest.sha256.slice(-12)}
        </p>
      ) : null}

      <p className="ic-dl-hint">
        下载完成后打开安装包，按提示允许「安装未知应用」即可安装。网页版与安卓版存档相互独立，可在「存档」中导出 JSON，再在另一端导入迁移。
      </p>
    </ModalShell>
  );
}
