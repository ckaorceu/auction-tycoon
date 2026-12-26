import { create } from 'zustand';
import type { RealtimeChannel, User } from '@supabase/supabase-js';
import type { VenueId } from '../engine/types';
import { setOnlineBridge, useGameStore, type OnlineGameBridge } from '../store/gameStore';
import { deriveSeed } from '../engine/rng';
import { RoomService } from './roomService';
import { LocalStorageDemoRepo } from './localRepo';
import { getMpSupabaseClient, isMpServerConfigured, MP_SUPABASE_ANON_KEY, MP_SUPABASE_URL } from './supabaseConfig';
import type { MpActionType, MpApiRequest, MpApiResponse, MpSnapshot } from './mpTypes';

const NICK_KEY = 'auction-mp-nickname-v1';
const LOCAL_SESSION_KEY = 'mp-demo-session-v1';

interface MpSessionUser {
  uid: string;
  email: string;
  isLocalDemo: boolean;
}

interface MpUiState {
  serverMode: 'supabase' | 'local-demo';
  authEmail: string | null;
  authReady: boolean;
  nickname: string;
  busy: boolean;
  error: string | null;
  notice: string | null;
  modalOpen: boolean;
  pendingInviteCode: string | null;
  setNickname(n: string): void;
  openModal(): void;
  closeModal(): void;
  clearError(): void;
}

function readSavedNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
}

export const useMpUiStore = create<MpUiState>((set) => ({
  serverMode: isMpServerConfigured() ? 'supabase' : 'local-demo',
  authEmail: null,
  authReady: false,
  nickname: readSavedNickname(),
  busy: false,
  error: null,
  notice: null,
  modalOpen: false,
  pendingInviteCode: null,
  setNickname(n) {
    set({ nickname: n.slice(0, 12) });
    try {
      localStorage.setItem(NICK_KEY, n.slice(0, 12));
    } catch {
      // ignore
    }
  },
  openModal() {
    set({ modalOpen: true, error: null });
  },
  closeModal() {
    set({ modalOpen: false, error: null });
  },
  clearError() {
    set({ error: null, notice: null });
  },
}));

class MpController {
  private user: MpSessionUser | null = null;
  private localRepo = new LocalStorageDemoRepo();
  private localService = new RoomService(this.localRepo);
  private bc: BroadcastChannel | null = null;
  private channel: RealtimeChannel | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeRoomId: string | null = null;
  private localVersion = 0;
  private tickInFlight = false;
  private actionInFlight = 0;
  private initialized = false;

  private bridge: OnlineGameBridge = {
    dispatch: (action, payload) => {
      if (action === 'noop') return;
      void this.sendAction(action as MpActionType, payload ?? {});
    },
    leaveRoom: () => {
      void this.leaveCurrentRoom();
    },
    requestRematch: () => {
      void this.rematch();
    },
  };

  private setUi(partial: Partial<MpUiState>): void {
    useMpUiStore.setState(partial);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    // 邀请链接参数 ?room=CODE
    try {
      const params = new URLSearchParams(window.location.search);
      const invite = (params.get('room') ?? '').toUpperCase().trim();
      if (/^[A-Z2-9]{6}$/.test(invite)) {
        this.setUi({ pendingInviteCode: invite, modalOpen: true });
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore URL parse
    }

    if (isMpServerConfigured()) {
      const client = getMpSupabaseClient()!;
      const { data } = await client.auth.getSession();
      if (data.session?.user) this.adoptSupabaseUser(data.session.user, false);
      this.setUi({ serverMode: 'supabase', authReady: true, authEmail: this.user?.email ?? null });
      client.auth.onAuthStateChange((_event, session) => {
        if (session?.access_token) void client.realtime.setAuth(session.access_token);
        if (session?.user && !session.user.is_anonymous) {
          this.adoptSupabaseUser(session.user, false);
          this.setUi({ authEmail: this.user?.email ?? null });
        } else if (!session) {
          this.user = null;
          this.setUi({ authEmail: null });
        }
      });
    } else {
      // 本地演示：恢复当前标签页的身份（不同标签页可用不同邮箱测试多真人）
      this.setUi({ serverMode: 'local-demo', authReady: true });
      const raw = sessionStorage.getItem(LOCAL_SESSION_KEY);
      if (raw) {
        try {
          const s = JSON.parse(raw) as { uid: string; email: string };
          if (s.uid && s.email) {
            this.user = { uid: s.uid, email: s.email, isLocalDemo: true };
            this.setUi({ authEmail: s.email });
          }
        } catch {
          // ignore
        }
      }
    }

    this.localRepo.onCommitted = (roomId, version) => {
      if (this.activeRoomId === roomId) this.bc?.postMessage({ roomId, version });
    };
  }

  private adoptSupabaseUser(u: User, localDemo: boolean): void {
    this.user = { uid: u.id, email: u.email ?? '', isLocalDemo: localDemo };
  }

  private requireUser(): MpSessionUser {
    if (!this.user) throw new Error('请先登录正式账号后再进入联机房');
    return this.user;
  }

  async signIn(email: string, password: string): Promise<void> {
    this.setUi({ busy: true, error: null, notice: null });
    try {
      const mode = useMpUiStore.getState().serverMode;
      if (mode === 'supabase') {
        const client = getMpSupabaseClient()!;
        const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error(error.message === 'Invalid login credentials' ? '邮箱或密码不正确' : error.message);
        if (!data.session?.user) throw new Error('登录失败，请重试');
        this.adoptSupabaseUser(data.session.user, false);
        await client.realtime.setAuth(data.session.access_token);
        this.setUi({ authEmail: data.session.user.email ?? email, notice: "登录成功" });
      } else {
        this.localDemoLogin(email, password);
      }
    } catch (e) {
      this.setUi({ error: e instanceof Error ? e.message : '登录失败' });
    } finally {
      this.setUi({ busy: false });
    }
  }

  async signUp(email: string, password: string): Promise<void> {
    this.setUi({ busy: true, error: null, notice: null });
    try {
      if (password.length < 6) throw new Error('密码至少需要 6 位');
      const mode = useMpUiStore.getState().serverMode;
      if (mode === 'supabase') {
        const client = getMpSupabaseClient()!;
        const { data, error } = await client.auth.signUp({ email: email.trim(), password });
        if (error) throw new Error(error.message);
        if (data.session?.user) {
          this.adoptSupabaseUser(data.session.user, false);
          await client.realtime.setAuth(data.session.access_token);
          this.setUi({ authEmail: data.session.user.email ?? email, notice: '注册并登录成功' });
        } else {
          this.setUi({ notice: '注册成功！如果项目开启了邮箱验证，请先到邮箱点击确认链接后再登录。' });
        }
      } else {
        this.localDemoLogin(email, password);
        this.setUi({ notice: '已进入本地演示身份（无需注册服务器账号）' });
      }
    } catch (e) {
      this.setUi({ error: e instanceof Error ? e.message : '注册失败' });
    } finally {
      this.setUi({ busy: false });
    }
  }

  private localDemoLogin(emailRaw: string, password: string): void {
    const email = emailRaw.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('本地演示也请输入合法邮箱格式（用于区分不同玩家身份）');
    if (password.length < 6) throw new Error('密码至少需要 6 位');
    // 同一邮箱固定同一 uid，便于刷新后重连回原座位；sessionStorage 按标签页隔离
    const uid = `local-${Math.abs(deriveSeed(email, 'local-mp-uid')).toString(36)}`;
    const s: MpSessionUser = { uid, email, isLocalDemo: true };
    sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ uid, email }));
    this.user = s;
    this.setUi({ authEmail: email });
  }

  async signOut(): Promise<void> {
    if (this.activeRoomId) await this.leaveCurrentRoom();
    if (this.user && !this.user.isLocalDemo) {
      const client = getMpSupabaseClient();
      await client?.auth.signOut();
    }
    sessionStorage.removeItem(LOCAL_SESSION_KEY);
    this.user = null;
    this.setUi({ authEmail: null, notice: '已退出联机账号' });
  }

  private async callServer(req: MpApiRequest): Promise<MpApiResponse> {
    const u = this.requireUser();
    if (useMpUiStore.getState().serverMode === 'supabase') {
      const client = getMpSupabaseClient()!;
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false, error: '登录已过期，请重新登录后再试' };
      const res = await fetch(`${MP_SUPABASE_URL}/functions/v1/mp-room`, {
        method: 'POST',
        headers: {
          apikey: MP_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(req),
      });
      let body: MpApiResponse;
      try {
        body = (await res.json()) as MpApiResponse;
      } catch {
        return { ok: false, error: `联机服务器响应异常（HTTP ${res.status}）` };
      }
      if (!res.ok && !body.error) return { ok: false, error: `联机请求失败（HTTP ${res.status}）` };
      return body;
    }

    // 本地多标签演示通道：直接调用同一套 RoomService（localStorage + Web Locks CAS）
    switch (req.op) {
      case 'create':
        return this.localService.createRoom(u.uid, req.venue ?? 'mass', req.nickname ?? '') as Promise<MpApiResponse>;
      case 'join':
        return this.localService.joinRoom(u.uid, req.code ?? '', req.nickname ?? '') as Promise<MpApiResponse>;
      case 'start':
        return this.localService.startMatch(u.uid, req.roomId!) as Promise<MpApiResponse>;
      case 'action':
        return this.localService.performAction(u.uid, req.roomId!, req.type!, req.payload ?? {}) as Promise<MpApiResponse>;
      case 'tick':
        return this.localService.tick(u.uid, req.roomId!) as Promise<MpApiResponse>;
      case 'state':
        return this.localService.fetchState(u.uid, req.roomId!) as Promise<MpApiResponse>;
      case 'rematch':
        return this.localService.rematch(u.uid, req.roomId!) as Promise<MpApiResponse>;
      case 'leave':
        return this.localService.leaveRoom(u.uid, req.roomId!) as Promise<MpApiResponse>;
      default:
        return { ok: false, error: '未知操作' };
    }
  }

  private applySnapshot(snap: MpSnapshot): void {
    if (!snap || this.activeRoomId && snap.meta.roomId !== this.activeRoomId) return;
    if (snap.version < this.localVersion) return; // 严格单调版本保护，防乱序回滚
    this.localVersion = snap.version;
    if (snap.meta.status === 'closed') {
      this.stopRoomSync();
      useGameStore.setState({ onlineActive: false, onlineMeta: null, game: null, phase: 'MENU' });
      useGameStore.getState().toast('房间已解散', 'info');
      return;
    }
    useGameStore.getState().applyOnlineSnapshot({
      game: snap.game,
      phase: snap.phase,
      meta: { ...snap.meta, serverNow: snap.serverNow },
    });
    this.setUi({ modalOpen: false });
  }

  async createRoom(venue: VenueId, nickname: string): Promise<void> {
    this.setUi({ busy: true, error: null });
    try {
      const u = this.requireUser();
      void u;
      const res = await this.callServer({ op: 'create', venue, nickname });
      if (!res.ok || !res.roomId || !res.snapshot) {
        this.setUi({ error: res.error ?? '创建房间失败' });
        return;
      }
      this.enterRoomState(res.roomId, res.code ?? '', res.snapshot);
    } catch (e) {
      this.setUi({ error: e instanceof Error ? e.message : '创建失败（请确认已登录且联机函数已部署）' });
    } finally {
      this.setUi({ busy: false });
    }
  }

  async joinRoom(code: string, nickname: string): Promise<void> {
    this.setUi({ busy: true, error: null });
    try {
      this.requireUser();
      const clean = code.trim().toUpperCase();
      if (clean.length !== 6) {
        this.setUi({ error: '请输入 6 位房间码' });
        return;
      }
      const res = await this.callServer({ op: 'join', code: clean, nickname });
      if (!res.ok || !res.roomId || !res.snapshot) {
        this.setUi({ error: res.error ?? '加入房间失败' });
        return;
      }
      this.setUi({ pendingInviteCode: null });
      this.enterRoomState(res.roomId, res.code ?? clean, res.snapshot);
    } catch (e) {
      this.setUi({ error: e instanceof Error ? e.message : '加入失败' });
    } finally {
      this.setUi({ busy: false });
    }
  }

  private enterRoomState(roomId: string, code: string, snap: MpSnapshot): void {
    this.stopRoomSync();
    this.activeRoomId = roomId;
    this.localVersion = 0;
    setOnlineBridge(this.bridge);
    this.applySnapshot(snap);
    void this.startRoomSync(roomId, code);
  }

  private async startRoomSync(roomId: string, code: string): Promise<void> {
    void code;
    // 1) Supabase Realtime：监听 mp_rooms 成员可读行的 version 变化
    if (useMpUiStore.getState().serverMode === 'supabase') {
      const client = getMpSupabaseClient()!;
      const { data } = await client.auth.getSession();
      if (data.session?.access_token) await client.realtime.setAuth(data.session.access_token);
      this.channel = client
        .channel(`mp-room-sync-${roomId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'mp_rooms', filter: `id=eq.${roomId}` }, (payload) => {
          const next = payload.new as { version?: number } | undefined;
          if (next?.version && next.version <= this.localVersion) return;
          void this.pullState();
        })
        .subscribe();
    } else {
      // 本地演示：BroadcastChannel 通知其它标签页拉取投影
      if (typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel('auction-mp-demo-v1');
        this.bc.onmessage = (ev: MessageEvent) => {
          const data = ev.data as { roomId?: string; version?: number } | undefined;
          if (data?.roomId === roomId && data.version !== undefined && data.version > this.localVersion) {
            void this.pullState();
          }
        };
      }
    }

    // 2) 定时心跳与权威时间推进（在途保护防止请求堆积）
    this.tickTimer = setInterval(() => {
      void this.doTick();
    }, 650);

    // 3) 慢速快照兜底轮询（Realtime 偶发断连或后台节流时仍能收敛）
    this.pollTimer = setInterval(() => {
      void this.pullState();
    }, 6_000);
  }

  private stopRoomSync(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.tickTimer = null;
    this.pollTimer = null;
    if (this.channel) {
      const client = getMpSupabaseClient();
      void client?.removeChannel(this.channel);
      this.channel = null;
    }
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    this.activeRoomId = null;
  }

  private async doTick(): Promise<void> {
    if (!this.activeRoomId || this.tickInFlight) return;
    this.tickInFlight = true;
    try {
      const res = await this.callServer({ op: 'tick', roomId: this.activeRoomId });
      if (!res.ok) return; // 网络抖动直接下一轮重试
      if (res.changed && res.snapshot) {
        this.applySnapshot(res.snapshot);
      } else if (res.currentVersion && res.currentVersion > this.localVersion) {
        await this.pullState();
      }
    } catch {
      // 忽略瞬时网络错误
    } finally {
      this.tickInFlight = false;
    }
  }

  private async pullState(): Promise<void> {
    if (!this.activeRoomId || useGameStore.getState().onlineActive === false) return;
    try {
      const res = await this.callServer({ op: 'state', roomId: this.activeRoomId });
      if (res.ok && res.snapshot) this.applySnapshot(res.snapshot);
    } catch {
      // ignore transient
    }
  }

  private async sendAction(type: MpActionType, payload: Record<string, unknown>): Promise<void> {
    if (!this.activeRoomId) return;
    const roomId = this.activeRoomId;
    try {
      const res = await this.callServer({ op: 'action', roomId, type, payload });
      if (res.ok && res.snapshot) {
        this.applySnapshot(res.snapshot);
      } else if (!res.ok && res.error) {
        useGameStore.getState().toast(res.error, 'info');
      }
    } catch {
      useGameStore.getState().toast('网络异常，请检查连接后重试', 'danger');
    }
  }

  async startMatch(): Promise<void> {
    if (!this.activeRoomId) return;
    this.setUi({ busy: true });
    try {
      const res = await this.callServer({ op: 'start', roomId: this.activeRoomId });
      if (res.ok && res.snapshot) this.applySnapshot(res.snapshot);
      else if (res.error) useGameStore.getState().toast(res.error, 'info');
    } finally {
      this.setUi({ busy: false });
    }
  }

  async rematch(): Promise<void> {
    if (!this.activeRoomId) return;
    const res = await this.callServer({ op: 'rematch', roomId: this.activeRoomId });
    if (res.ok && res.snapshot) this.applySnapshot(res.snapshot);
    else if (res.error) useGameStore.getState().toast(res.error, 'info');
  }

  async leaveCurrentRoom(): Promise<void> {
    const roomId = this.activeRoomId;
    setOnlineBridge(null);
    this.stopRoomSync();
    useGameStore.setState({ onlineActive: false, onlineMeta: null, game: null, phase: 'MENU', modal: null });
    if (roomId) {
      try {
        await this.callServer({ op: 'leave', roomId });
      } catch {
        // 已退出本地状态，远端心跳超时也会自动离线
      }
    }
  }

  async copyInviteLink(): Promise<string> {
    const code = useGameStore.getState().onlineMeta?.code;
    if (!code) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const path = typeof window !== 'undefined' ? window.location.pathname : '/';
    return `${origin}${path}?room=${code}`;
  }

  get busyCount(): number {
    return this.actionInFlight;
  }
}

export const mpController = new MpController();
