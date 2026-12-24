import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { loadLang } from './services/i18n';
import { savedSettings } from './services/settings';
import { askEarly } from './services/startup';

askEarly();

// The visitor's language first, so that nothing shows in English and then changes.
loadLang(savedSettings().lang)
  .catch(() => {}) // offline: English texts are always there
  .finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  );
