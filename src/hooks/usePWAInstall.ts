import { useEffect, useState } from 'react';
import { isAndroidPlayStoreCompanionMode } from '../utils/playStoreMode';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let cachedAppInstalled = false;
let listenersInitialized = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((cb) => cb());
}

function detectPlayStoreOrAppShell(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isAndroidPlayStoreCompanionMode()) return true;
    if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
      return true;
    }
    const ua = window.navigator.userAgent || '';
    const isAndroidWebView =
      /; wv\)/i.test(ua) ||
      (/\bandroid\b/i.test(ua) && /\bversion\/\d/i.test(ua) && /\bchrome\/\d/i.test(ua));
    if (isAndroidWebView) return true;
    return false;
  } catch {
    return false;
  }
}

function detectStandaloneInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      cachedAppInstalled ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      (typeof document !== 'undefined' && document.referrer.startsWith('android-app://'))
    );
  } catch {
    return false;
  }
}

function ensureGlobalPwaListeners() {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    if (detectPlayStoreOrAppShell()) return;
    e.preventDefault();
    cachedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    cachedAppInstalled = true;
    cachedDeferredPrompt = null;
    notifySubscribers();
  });
}

// Initialize listeners eagerly on module import so beforeinstallprompt is captured
// even before modals (such as the Login modal) mount.
ensureGlobalPwaListeners();

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => cachedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneInstalled());
  const [isPlayStoreBlocked, setIsPlayStoreBlocked] = useState<boolean>(() =>
    detectPlayStoreOrAppShell()
  );
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    ensureGlobalPwaListeners();

    const syncState = () => {
      setDeferredPrompt(cachedDeferredPrompt);
      setIsInstalled(detectStandaloneInstalled());
      setIsPlayStoreBlocked(detectPlayStoreOrAppShell());
    };

    syncState();

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    subscribers.add(syncState);
    return () => {
      subscribers.delete(syncState);
    };
  }, []);

  const install = async () => {
    const promptEvent = deferredPrompt || cachedDeferredPrompt;
    if (!promptEvent || isPlayStoreBlocked) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      cachedAppInstalled = true;
      cachedDeferredPrompt = null;
      notifySubscribers();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt) && !isInstalled && !isPlayStoreBlocked,
    isInstalled,
    isPlayStoreBlocked,
    isIOS,
    install,
  };
}

