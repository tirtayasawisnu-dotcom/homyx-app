import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {triggerChunkRecoveryReload} from './utils/chunkRecovery';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  triggerChunkRecoveryReload();
});

createRoot(document.getElementById('root')!).render(<App />);
