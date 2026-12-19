import { useEffect } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { ProgressLine } from './design/components';
import { useAnalysis } from './analysis/manager';
import { useApp } from './lib/appState';
import { routes } from './plugins/registry';
import { LibraryScreen } from './features/library/LibraryScreen';
import { ReviewScreen } from './features/review/ReviewScreen';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { SetupScreen } from './features/setup/SetupScreen';
import { initSync } from './sync';
import { SyncIndicator } from './sync/SyncIndicator';
import './app.css';

function TopBar() {
  const engine = useApp((s) => s.engine);
  const settings = useApp((s) => s.settings);
  const progress = useAnalysis((s) => s.progress);
  const currentId = useAnalysis((s) => s.currentId);
  const queued = useAnalysis((s) => s.queue.length);
  const extra = routes();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <span className="wordmark serif">Margin</span>
        <nav className="nav">
          <NavLink to="/" end className="nav-link">
            Library
          </NavLink>
          {extra.map((r) => (
            <NavLink key={r.path} to={r.path} className="nav-link">
              {r.label}
            </NavLink>
          ))}
          <NavLink to="/settings" className="nav-link">
            Settings
          </NavLink>
        </nav>
        <div className="topbar-status">
          {currentId && progress ? (
            <span className="t-2">
              {progress.label}
              {progress.detail ? <span className="t-3"> · {progress.detail}</span> : null}
              {queued ? <span className="t-3"> · {queued} queued</span> : null}
            </span>
          ) : engine?.state === 'ready' ? (
            <span className="t-3">
              {engine.name} · {settings ? settings.enginePreset.charAt(0).toUpperCase() + settings.enginePreset.slice(1) : ''}
            </span>
          ) : (
            <span className="t-3">No engine</span>
          )}
          <SyncIndicator />
        </div>
      </div>
      <ProgressLine className="topbar-progress" value={currentId ? (progress?.overall ?? 0) : undefined} />
    </header>
  );
}

function Shell() {
  const engine = useApp((s) => s.engine);
  const dismissed = useApp((s) => s.setupDismissed);
  const location = useLocation();
  const needsSetup = engine && engine.state !== 'ready' && !dismissed && location.pathname !== '/settings';
  return (
    <div className="shell">
      <TopBar />
      <main className="main">
        {needsSetup ? (
          <SetupScreen />
        ) : (
          <Routes>
            <Route path="/" element={<LibraryScreen />} />
            <Route path="/game/:id" element={<ReviewScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            {routes().map((r) => (
              <Route key={r.path} path={r.path} element={<r.component />} />
            ))}
          </Routes>
        )}
      </main>
    </div>
  );
}

export function App() {
  const load = useApp((s) => s.load);
  const loaded = useApp((s) => !!s.settings);
  useEffect(() => {
    void load().then(() => initSync());
  }, [load]);
  if (!loaded) return null;
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
