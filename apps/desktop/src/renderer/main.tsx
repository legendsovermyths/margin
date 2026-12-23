import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design/fonts';
import './design/tokens.css';
import './design/base.css';
import { App } from './app';
import { installPlugins } from './plugins';
import { installPieceStyles } from './design/pieces';
import { clearOldCaches } from './db/schema';

installPlugins();
installPieceStyles();
void clearOldCaches();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
