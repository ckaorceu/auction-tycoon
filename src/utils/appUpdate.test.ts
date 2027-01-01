import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchManifest,
  fmtBytes,
  manifestDownloadSources,
  CNB_VERSION_MANIFEST_URL,
  ANDROID_VERSION_MANIFEST_URLS,
  isNewerVersion,
  isValidManifest,
  readSkipVersion,
  shouldPromptUpdate,
  SKIP_VERSION_KEY,
  TIMEOUT_MESSAGE,
  toUpdateError,
  withTimeout,
  writeSkipVersion,
  type AppVersionManifest,
  resolveManifestUrl,
  ANDROID_VERSION_MANIFEST_URL,
} from './appUpdate';

const manifest: AppVersionManifest = {
  versionName: '1.7.0',
  versionCode: 8,
  apkUrl: 'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
  apkMirrorUrl: 'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
  sha256: 'a'.repeat(64),
  size: 7035538,
  notes: '测试更新',
};

describe('安卓应用内更新版本清单校验', () => {
  const store = new Map<string, string>();
  const origLocal = globalThis.localStorage;
  const fakeLocal = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => { store.delete(k); },
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
  } as Storage;

  afterEach(() => {
    writeSkipVersion(null);
    Object.defineProperty(globalThis, 'localStorage', { value: origLocal, configurable: true, writable: true });
  });

  const installLocal = (): void => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', { value: fakeLocal, configurable: true, writable: true });
  };

  it('仅当远端版本更高且未被忽略时提示更新', () => {
    expect(isNewerVersion(8, 7)).toBe(true);
    expect(isNewerVersion(7, 7)).toBe(false);
    expect(isNewerVersion(6, 7)).toBe(false);
    expect(shouldPromptUpdate(manifest, 7, null)).toBe(true);
    expect(shouldPromptUpdate(manifest, 8, null)).toBe(false);
    expect(shouldPromptUpdate(manifest, 7, 8)).toBe(false);
    expect(shouldPromptUpdate(null, 7, null)).toBe(false);
  });

  it('忽略版本持久化后可读取并清除', () => {
    installLocal();
    expect(readSkipVersion()).toBeNull();
    writeSkipVersion(8);
    expect(readSkipVersion()).toBe(8);
    expect(shouldPromptUpdate(manifest, 7, readSkipVersion())).toBe(false);
    writeSkipVersion(null);
    expect(localStorage.getItem(SKIP_VERSION_KEY)).toBeNull();
  });

  it('拒绝非法清单（非 HTTPS、错误 SHA-256、非整数版本号）', () => {
    expect(isValidManifest(manifest)).toBe(true);
    expect(isValidManifest({ ...manifest, apkUrl: 'http://insecure.example.com/a.apk' })).toBe(false);
    expect(isValidManifest({ ...manifest, sha256: 'short' })).toBe(false);
    expect(isValidManifest({ ...manifest, versionCode: 7.5 })).toBe(false);
    expect(isValidManifest({})).toBe(false);
    expect(fmtBytes(7035538)).toBe('6.7 MB');
    expect(fmtBytes(51200)).toBe('50 KB');
  });

  it('下载源顺序为 CNB 主源 → 站点镜像 → GitHub 备用，去重并拒绝非 HTTPS', () => {
    expect(
      manifestDownloadSources({
        apkUrl: 'https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/downloads/auction-tycoon-android.apk',
        apkSiteUrl: 'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
        apkMirrorUrl: 'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
      }),
    ).toEqual([
      'https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/downloads/auction-tycoon-android.apk',
      'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
      'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
    ]);
    // 旧清单无 apkSiteUrl 时仍按 apkUrl → apkMirrorUrl 回退
    expect(
      manifestDownloadSources({
        apkUrl: 'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
        apkMirrorUrl: 'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
      }),
    ).toEqual([
      'https://game.tutw.cn/downloads/auction-tycoon-android.apk',
      'https://github.com/ckaorceu/auction-tycoon/releases/download/android-v1.1.0/auction-tycoon-android.apk',
    ]);
    // 重复源只保留一次，非 HTTPS 源被丢弃
    expect(
      manifestDownloadSources({
        apkUrl: 'https://cnb.cool/a.apk',
        apkSiteUrl: 'https://cnb.cool/a.apk',
        apkMirrorUrl: 'http://insecure.example.com/a.apk',
      }),
    ).toEqual(['https://cnb.cool/a.apk']);
  });

  it('清单中的站点镜像与备用源必须是 HTTPS，安卓清单优先 CNB', () => {
    expect(isValidManifest({ ...manifest, apkSiteUrl: 'https://game.tutw.cn/a.apk' })).toBe(true);
    expect(isValidManifest({ ...manifest, apkSiteUrl: 'http://game.tutw.cn/a.apk' })).toBe(false);
    expect(isValidManifest({ ...manifest, apkMirrorUrl: 'ftp://example.com/a.apk' })).toBe(false);
    expect(CNB_VERSION_MANIFEST_URL).toBe('https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/version.json');
    expect(ANDROID_VERSION_MANIFEST_URLS[0]).toBe(CNB_VERSION_MANIFEST_URL);
    expect(ANDROID_VERSION_MANIFEST_URLS[1]).toBe('https://game.tutw.cn/version.json');
  });

  it('安卓原生从线上域名读取更新清单，网页端走站点相对路径', () => {
    expect(ANDROID_VERSION_MANIFEST_URL).toBe('https://game.tutw.cn/version.json');
    expect(resolveManifestUrl(true, '/')).toBe('https://game.tutw.cn/version.json');
    expect(resolveManifestUrl(false, '/')).toBe('/version.json');
    expect(resolveManifestUrl(false, '/sub')).toBe('/sub/version.json');
    expect(resolveManifestUrl(false, '/sub/')).toBe('/sub/version.json');
  });

  it('fetchManifest 成功解析合法清单并附带防缓存时间戳', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(manifest), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const got = await fetchManifest('https://game.tutw.cn/version.json');
      expect(got.versionName).toBe('1.7.0');
      expect(got.versionCode).toBe(8);
      const calledUrl = String((fetchMock.mock.calls as unknown[][])[0][0]);
      expect(calledUrl).toMatch(/^https:\/\/game\.tutw\.cn\/version\.json\?t=\d+$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('fetchManifest 对 HTTP 错误、坏 JSON、非法清单与网络异常给出清晰提示', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    await expect(fetchManifest('https://game.tutw.cn/version.json')).rejects.toThrow('版本清单读取失败（HTTP 503）');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>bad</html>', { status: 200 })));
    await expect(fetchManifest('https://game.tutw.cn/version.json')).rejects.toThrow('版本清单解析失败');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ versionName: 'x' }), { status: 200 })));
    await expect(fetchManifest('https://game.tutw.cn/version.json')).rejects.toThrow('版本清单格式无效');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchManifest('https://game.tutw.cn/version.json')).rejects.toThrow('网络异常，无法连接更新服务器');
    vi.unstubAllGlobals();
  });

  it('withTimeout / fetchManifest 超时会拒绝并返回可读提示', async () => {
    vi.useFakeTimers();
    try {
      const never = new Promise<never>(() => {});
      const p = withTimeout(never, 500);
      const assertion = expect(p).rejects.toThrow(TIMEOUT_MESSAGE);
      await vi.advanceTimersByTimeAsync(500);
      await assertion;

      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
      const q = fetchManifest('https://game.tutw.cn/version.json', 300);
      const assertion2 = expect(q).rejects.toThrow(TIMEOUT_MESSAGE);
      await vi.advanceTimersByTimeAsync(300);
      await assertion2;
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('toUpdateError 保留 Error 消息并兜底非 Error 值', () => {
    expect(toUpdateError(new Error('自定义错误'), '兜底')).toBe('自定义错误');
    expect(toUpdateError('oops', '兜底')).toBe('兜底');
    expect(toUpdateError(new Error(''), '兜底')).toBe('兜底');
  });
});
