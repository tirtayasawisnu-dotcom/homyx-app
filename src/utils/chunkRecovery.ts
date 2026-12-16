import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'homyx_chunk_reload_ts';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
      ? error
      : String(error || '');
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror') ||
    lower.includes('unable to preload css')
  );
}

/**
 * Triggers a single safe page reload (with 15s cooldown via sessionStorage)
 * to recover from stale Vite chunk hashes after a new deployment.
 * Returns true if a reload was initiated, false if cooldown is active.
 */
export function triggerChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastTsRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastTs = lastTsRaw ? Number(lastTsRaw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastTs) && now - lastTs < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // sessionStorage might be unavailable in restricted webviews; proceed carefully
  }

  // Ask active service worker (if any) to check for latest build before reloading
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => undefined))))
      .catch(() => undefined)
      .finally(() => {
        window.location.reload();
      });
  } else {
    window.location.reload();
  }
  return true;
}

/**
 * Drop-in replacement for React.lazy that automatically reloads once if a
 * freshly deployed build invalidated an older hashed chunk.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await factory();
    } catch (error) {
      if (isChunkLoadError(error) && triggerChunkRecoveryReload()) {
        // Keep Suspense fallback visible while the browser reloads
        return await new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}
