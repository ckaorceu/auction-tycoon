const ACTIVE_ROOM_KEY = 'auction-mp-active-room-v1';
const MAX_RESUME_AGE_MS = 12 * 60 * 60 * 1000;

export interface ActiveRoomMemo {
  roomId: string;
  code: string;
  uid: string;
  savedAt: number;
}

/** 只恢复本标签页同一登录用户、且 12 小时内的房间，防止串号或拉回远古房间 */
export function canResumeRoom(memo: ActiveRoomMemo | null, uid: string | null | undefined, now = Date.now()): boolean {
  return Boolean(
    memo && uid && memo.uid === uid && memo.roomId && memo.code &&
    now - memo.savedAt >= 0 && now - memo.savedAt <= MAX_RESUME_AGE_MS,
  );
}

export function loadActiveRoomMemo(now = Date.now()): ActiveRoomMemo | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_ROOM_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as ActiveRoomMemo;
    if (!m.roomId || !m.code || !m.uid || typeof m.savedAt !== 'number') {
      sessionStorage.removeItem(ACTIVE_ROOM_KEY);
      return null;
    }
    if (now - m.savedAt > MAX_RESUME_AGE_MS || now - m.savedAt < -60_000) {
      sessionStorage.removeItem(ACTIVE_ROOM_KEY);
      return null;
    }
    return m;
  } catch {
    clearActiveRoomMemo();
    return null;
  }
}

export function saveActiveRoomMemo(roomId: string, code: string, uid: string): void {
  try {
    sessionStorage.setItem(ACTIVE_ROOM_KEY, JSON.stringify({ roomId, code, uid, savedAt: Date.now() }));
  } catch {
    // ignore storage quota / privacy mode
  }
}

export function clearActiveRoomMemo(): void {
  try {
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
  } catch {
    // ignore
  }
}
