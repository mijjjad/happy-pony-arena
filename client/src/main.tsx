import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startEffects } from './fx';
import { LangProvider } from './i18n';
import './styles/app.css';
import './styles/brand.css';
import './styles/arena.css';

startEffects();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <App />
    </LangProvider>
  </StrictMode>
);
