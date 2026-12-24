import { useEffect, useState } from 'react';
import { Tabs } from '../../design/components';
import { PracticeView } from './PracticeView';
import { ProgressView } from './ProgressView';
import { TodayView } from './TodayView';
import { checkNewGames, useTrainerConfig } from './store';
import '../review/review.css';
import './tactics.css';

type Tab = 'today' | 'practice' | 'progress';

export function TacticsScreen() {
  const [tab, setTab] = useState<Tab>('today');
  useEffect(checkNewGames, []);
  return (
    <div className="tactics-screen">
      <header className="tt-head">
        <h1 className="serif tt-title">Tactics</h1>
        <Tabs
          items={[
            { id: 'today', label: 'Today' },
            { id: 'practice', label: 'Practice' },
            { id: 'progress', label: 'Progress' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </header>
      {tab === 'today' && <TodayView onPractice={() => setTab('practice')} />}
      {tab === 'practice' && <PracticeView />}
      {tab === 'progress' && (
        <ProgressView
          onPractise={(theme) => {
            useTrainerConfig.getState().set({ mode: 'bank', level: 'match', themes: [theme] });
            setTab('practice');
          }}
        />
      )}
    </div>
  );
}
