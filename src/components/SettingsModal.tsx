import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { isNativeApp, useLandscapeMode } from '../hooks/useLandscapeMode';
import { isNativeAndroid, useAppUpdaterStore } from '../hooks/useAppUpdater';
import { ModalShell } from './ModalShell';

/** 设置弹窗：收纳音效、减少动效、横屏全屏以及常用辅助弹窗入口（不再挤在主界面顶栏/页脚） */
export function SettingsModal() {
  const settings = useGameStore((s) => s.settings);
  const setMuted = useGameStore((s) => s.setMuted);
  const setReduceMotion = useGameStore((s) => s.setReduceMotion);
  const setGodMode = useGameStore((s) => s.setGodMode);
  const openModal = useGameStore((s) => s.openModal);
  const closeModal = useGameStore((s) => s.closeModal);
  const hasGame = useGameStore((s) => Boolean(s.game && s.phase !== 'MENU'));
  const { landscapeActive, toggleLandscape } = useLandscapeMode();
  const checkForUpdate = useAppUpdaterStore((s) => s.checkForUpdate);
  const [checking, setChecking] = useState(false);

  const onCheckUpdate = async (): Promise<void> => {
    setChecking(true);
    const result = await checkForUpdate(true);
    setChecking(false);
    if (result === 'up-to-date') {
      closeModal();
      useGameStore.getState().toast('当前已是最新版本', 'info');
    } else if (result === 'error') {
      const detail = useAppUpdaterStore.getState().error;
      useGameStore.getState().toast(detail ? `检查更新失败：${detail}` : '检查更新失败，请检查网络后重试', 'danger');
    }
  };

  return (
    <ModalShell title="设置与辅助功能" icon="settings" onClose={closeModal}>
      <div className="settings-list">
        <div className="setting-row">
          <div>
            <b>音效</b>
            <small>Web Audio 实时合成的出价、落槌与分红提示音</small>
          </div>
          <button type="button" className={`btn btn-sm${settings.muted ? '' : ' btn-primary'}`} onClick={() => setMuted(!settings.muted)} aria-pressed={!settings.muted}>
            {settings.muted ? '已关闭（点击开启）' : '已开启'}
          </button>
        </div>

        <div className="setting-row">
          <div>
            <b>减少动效</b>
            <small>关闭翻牌、粒子、缩放与呼吸动画，适合省电或晕动敏感</small>
          </div>
          <button
            type="button"
            className={`btn btn-sm${settings.reduceMotion ? ' btn-primary' : ''}`}
            onClick={() => setReduceMotion(!settings.reduceMotion)}
            aria-pressed={settings.reduceMotion}
          >
            {settings.reduceMotion ? '已开启' : '已关闭（标准动效）'}
          </button>
        </div>

        <div className="setting-row">
          <div>
            <b>上帝模式</b>
            <small>仅单机赛季 / 每日挑战生效：全知盲盒全部藏品并获得 1 亿硬币；联机与轻联机挑战不生效</small>
          </div>
          <button
            type="button"
            className={`btn btn-sm${settings.godMode ? ' btn-primary' : ''}`}
            onClick={() => setGodMode(!settings.godMode)}
            aria-pressed={settings.godMode}
          >
            {settings.godMode ? '已开启' : '已关闭（标准规则）'}
          </button>
        </div>

        {!isNativeApp() ? (
          <div className="setting-row">
            <div>
              <b>下载安卓版</b>
              <small>推荐安装官方安卓 APK：系统级横屏全屏、本地加载、应用内一键更新</small>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => openModal('download')}>
              查看下载
            </button>
          </div>
        ) : null}

        {!isNativeApp() ? (
          <div className="setting-row">
            <div>
              <b>横屏全屏锁定</b>
              <small>浏览器全屏并锁定横屏方向（原生 APK 已系统级锁定横屏，无需此项）</small>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void toggleLandscape()}>
              {landscapeActive ? '退出横屏锁定' : '开启横屏全屏'}
            </button>
          </div>
        ) : null}

        {isNativeAndroid() ? (
          <div className="setting-row">
            <div>
              <b>检查更新</b>
              <small>从服务器获取最新安卓安装包，下载校验后在游戏内覆盖安装</small>
            </div>
            <button type="button" className="btn btn-sm btn-primary" disabled={checking} onClick={() => void onCheckUpdate()}>
              {checking ? '检查中…' : '立即检查'}
            </button>
          </div>
        ) : null}
      </div>

      <h3 className="settings-sub">快捷入口（打开新弹窗会自动替换当前弹窗，游戏计时暂停）</h3>
      <div className="settings-links">
        <button type="button" className="btn" onClick={() => openModal('rules')}>
          玩法与规则说明
        </button>
        <button type="button" className="btn" onClick={() => openModal('achievements')}>
          成就列表
        </button>
        {hasGame ? (
          <>
            <button type="button" className="btn" onClick={() => openModal('clues')}>
              我的线索记录
            </button>
            <button type="button" className="btn" onClick={() => openModal('logDetail')}>
              完整竞价日志
            </button>
          </>
        ) : null}
      </div>

      <p className="settings-note">音效与动效设置会自动写入本地存档，刷新或重开游戏仍然生效。</p>
    </ModalShell>
  );
}
