import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './design/fonts';
import './design/tokens.css';
import './design/base.css';
import { App } from './app';
import { installPlugins } from './plugins';
import { installPieceStyles } from './design/pieces';
import { clearOldCaches, db } from './db/schema';
import { dexieSyncStore } from './sync/store';
import { mergeDuplicates } from '@margin/app/library/duplicates';

installPlugins();
installPieceStyles();
void clearOldCaches().then(() => mergeDuplicates(dexieSyncStore(db)));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
