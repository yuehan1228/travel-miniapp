import Taro from '@tarojs/taro';
import type { UserProfile, WechatLoginResponseData } from '@travel-miniapp/schemas';
import { request } from './api.ts';

export const SESSION_STORAGE_KEY = 'travel_miniapp_session';

export interface StoredSession {
  token: string;
  expiresAt: string;
  user: UserProfile;
}

export function getSession(): StoredSession | null {
  try {
    const session = Taro.getStorageSync(SESSION_STORAGE_KEY);
    if (!session || typeof session !== 'object' || !session.token) {
      return null;
    }
    return session as StoredSession;
  } catch {
    return null;
  }
}

export function isSessionValid(session: StoredSession | null): boolean {
  if (!session || !session.token || !session.expiresAt) {
    return false;
  }
  const expiryTime = new Date(session.expiresAt).getTime();
  // Buffer of 60 seconds before expiration
  return expiryTime - 60_000 > Date.now();
}

export function getValidToken(): string | null {
  const session = getSession();
  if (isSessionValid(session)) {
    return session!.token;
  }
  return null;
}

export function setSession(session: StoredSession): void {
  try {
    Taro.setStorageSync(SESSION_STORAGE_KEY, session);
  } catch (error) {
    console.error('Failed to store session:', error);
  }
}

export function clearSession(): void {
  try {
    Taro.removeStorageSync(SESSION_STORAGE_KEY);
  } catch (error) {
    console.error('Failed to clear session:', error);
  }
}

let pendingLoginPromise: Promise<string> | null = null;

export async function login(forceRefresh = false): Promise<string> {
  if (!forceRefresh) {
    const existingToken = getValidToken();
    if (existingToken) {
      return existingToken;
    }
  }

  if (pendingLoginPromise) {
    return pendingLoginPromise;
  }

  pendingLoginPromise = (async () => {
    try {
      const loginRes = await Taro.login();
      if (!loginRes.code) {
        throw new Error('wx.login failed: missing code');
      }

      const res = await request<WechatLoginResponseData>({
        url: '/auth/wechat/login',
        method: 'POST',
        data: { code: loginRes.code },
        skipAuth: true
      });

      const session: StoredSession = {
        token: res.token,
        expiresAt: res.expiresAt,
        user: res.user
      };

      setSession(session);
      return session.token;
    } finally {
      pendingLoginPromise = null;
    }
  })();

  return pendingLoginPromise;
}

