const COMPANION_STORAGE_KEY = 'homyx_android_companion';

/**
 * Detects whether the app is running inside the Google Play Android TWA / Companion shell.
 * - Activates when launched via `android-app://` referrer, `?app=android` / `?platform=android` / `?mode=playstore`,
 *   Capacitor Android bridge, or standalone PWA mode on Android devices.
 * - Can be cleared explicitly during testing with `?app=web` or `?playstore=0`.
 * - Standard desktop and mobile web browsers always return `false` so website billing & pricing remain intact.
 */
export function isAndroidPlayStoreCompanionMode(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    const params = new URLSearchParams(window.location.search);
    const appParam = (params.get('app') || params.get('platform') || '').toLowerCase();
    const playstoreParam = (params.get('playstore') || params.get('mode') || '').toLowerCase();

    if (appParam === 'web' || playstoreParam === '0' || playstoreParam === 'web') {
      window.sessionStorage.removeItem(COMPANION_STORAGE_KEY);
      return false;
    }

    if (
      appParam === 'android' ||
      playstoreParam === '1' ||
      playstoreParam === 'playstore' ||
      playstoreParam === 'android'
    ) {
      window.sessionStorage.setItem(COMPANION_STORAGE_KEY, '1');
      return true;
    }

    if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
      window.sessionStorage.setItem(COMPANION_STORAGE_KEY, '1');
      return true;
    }

    const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor;
    if (cap?.getPlatform?.() === 'android') {
      window.sessionStorage.setItem(COMPANION_STORAGE_KEY, '1');
      return true;
    }

    const isAndroidUA = /android/i.test(window.navigator.userAgent || '');
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isAndroidUA && isStandalone) {
      return true;
    }

    return window.sessionStorage.getItem(COMPANION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
