import { auth } from '../firebase';

export type PushSubscriptionStatus =
  | 'unsupported'
  | 'ios_need_pwa'
  | 'denied'
  | 'subscribed'
  | 'unsubscribed';

export type PushNotificationTarget = 'pengurus' | 'warga' | 'user';
export type PushNotificationUrgency = 'very-low' | 'low' | 'normal' | 'high';

export interface SubscribeHomyxPushParams {
  perumahanId: string;
  role: string;
  nama?: string;
}

export interface UnsubscribeHomyxPushParams {
  perumahanId: string;
  role: string;
}

export interface SendHomyxPushParams {
  perumahanId: string;
  target: PushNotificationTarget;
  targetUid?: string;
  title: string;
  body: string;
  tag?: string;
  url?: string;
  urgency?: PushNotificationUrgency;
}

function getPushApiUrl(): string {
  const raw = (import.meta.env.VITE_PUSH_API_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

function getVapidPublicKey(): string {
  const raw = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';
  return raw.trim();
}

export function isPushConfigured(): boolean {
  return Boolean(getPushApiUrl() && getVapidPublicKey());
}

export function isPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;

  const isStandaloneDisplay =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const isSafariStandalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  return !isStandaloneDisplay && !isSafariStandalone;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const existing =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    if (existing) return existing;
    return null;
  } catch {
    return null;
  }
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    let reg = await getActiveServiceWorkerRegistration();
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
    }
    const readyReg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration | null>((resolve) =>
        window.setTimeout(() => resolve(reg), 4000)
      ),
    ]);
    return readyReg || reg;
  } catch {
    return null;
  }
}

export async function getPushSubscriptionStatus(): Promise<PushSubscriptionStatus> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIosNonStandalone()) return 'ios_need_pwa';
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (!isPushConfigured()) return 'unsubscribed';

  try {
    const reg = await getActiveServiceWorkerRegistration();
    if (!reg || !reg.pushManager) return 'unsubscribed';
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'subscribed' : 'unsubscribed';
  } catch {
    return 'unsubscribed';
  }
}

export async function subscribeHomyxPush(
  params: SubscribeHomyxPushParams
): Promise<boolean> {
  const apiUrl = getPushApiUrl();
  const vapidPublicKey = getVapidPublicKey();
  if (!apiUrl || !vapidPublicKey) return false;
  if (!params.perumahanId || isIosNonStandalone() || !isPushSupported()) return false;

  try {
    const user = auth.currentUser;
    if (!user) return false;

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;

    const reg = await ensureServiceWorkerRegistration();
    if (!reg || !reg.pushManager) return false;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const idToken = await user.getIdToken();
    const res = await fetch(`${apiUrl}/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        perumahan_id: params.perumahanId,
        role: params.role,
        nama: params.nama || '',
        subscription: sub.toJSON(),
      }),
    });

    return res.ok;
  } catch {
    return false;
  }
}

export async function unsubscribeHomyxPush(
  params: UnsubscribeHomyxPushParams
): Promise<boolean> {
  const apiUrl = getPushApiUrl();
  const vapidPublicKey = getVapidPublicKey();
  if (!apiUrl || !vapidPublicKey) return false;
  if (!isPushSupported()) return false;

  try {
    const reg = await getActiveServiceWorkerRegistration();
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    const endpoint = sub?.endpoint || '';

    if (sub) {
      await sub.unsubscribe();
    }

    const user = auth.currentUser;
    if (user && endpoint) {
      const idToken = await user.getIdToken();
      await fetch(`${apiUrl}/unsubscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          perumahan_id: params.perumahanId,
          role: params.role,
          endpoint,
        }),
      }).catch(() => undefined);
    }

    return true;
  } catch {
    return false;
  }
}

export async function sendHomyxPush(params: SendHomyxPushParams): Promise<void> {
  const apiUrl = getPushApiUrl();
  const vapidPublicKey = getVapidPublicKey();
  if (!apiUrl || !vapidPublicKey) return;
  if (!params.perumahanId || !params.title) return;
  if (params.target === 'user' && !params.targetUid) return;

  try {
    const user = auth.currentUser;
    if (!user) return;
    const idToken = await user.getIdToken();
    if (!idToken) return;

    await fetch(`${apiUrl}/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        perumahan_id: params.perumahanId,
        target: params.target,
        ...(params.targetUid ? { target_uid: params.targetUid } : {}),
        title: params.title,
        body: params.body,
        ...(params.tag ? { tag: params.tag } : {}),
        url: params.url || '/',
        ...(params.urgency ? { urgency: params.urgency } : {}),
      }),
    });
  } catch {
    // Fire-and-forget: gagal senyap agar tidak mengganggu alur utama aplikasi
  }
}
