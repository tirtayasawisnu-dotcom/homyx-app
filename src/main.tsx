import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {triggerChunkRecoveryReload} from './utils/chunkRecovery';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  triggerChunkRecoveryReload();
});

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloadedOnControllerChange = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only auto-reload when upgrading an existing SW controller (e.g. migrating off stale cache)
    if (!hadController || hasReloadedOnControllerChange) {
      return;
    }
    hasReloadedOnControllerChange = true;
    triggerChunkRecoveryReload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        registration.update().catch(() => undefined);

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => undefined);
          }
        });
      })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
