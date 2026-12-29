import '@fontsource/departure-mono/400.css';
import '@fontsource/jersey-10/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './ui/styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { loadPixelFont } from './render/pixel';
import { act, useStore } from './ui/store';
import { rt } from './ui/runtime';

// Las pruebas de extremo a extremo comprueban el estado real a través de este gancho, no sólo lo que se ve.
(window as any).foundry = { act, store: useStore, rt };
const root = createRoot(document.getElementById('root')!);
await Promise.all([loadPixelFont(), act.boot()]);
root.render(<App />);
