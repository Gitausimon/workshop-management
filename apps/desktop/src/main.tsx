import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// LEGACY_DISABLED: Preserved without rewriting so the full workshop system can be re-enabled later.
// import './styles/theme.css';
// import { App } from './App.js';
import { AtelierApp } from './atelier/AtelierApp.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AtelierApp />
  </StrictMode>
);


