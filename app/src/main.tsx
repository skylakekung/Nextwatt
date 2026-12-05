/** Entry point: fonts, styles, the app model and the React root. */
import './i18n.ts';
import '@fontsource/prompt/400.css';
import '@fontsource/prompt/500.css';
import '@fontsource/prompt/600.css';
import '@fontsource/prompt/800.css';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/800.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { AppModel } from './data/app-model.ts';
import { installKeyboardInsets } from './lib/keyboard.ts';
import { preferencesKV } from './lib/kv.ts';
import { secureStore } from './lib/secure.ts';

const baseUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:4415';
const model = new AppModel({ kv: preferencesKV, secrets: secureStore, baseUrl });

installKeyboardInsets();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App model={model} />
  </StrictMode>,
);
