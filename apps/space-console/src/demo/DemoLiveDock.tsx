import { Film, Plug } from 'lucide-react';
import { useI18n } from '../i18n';
import type { DemoDirectorState } from './demo-helpers';
import './demo-overlay.css';

export interface DemoLiveDockProps {
  state: DemoDirectorState | null;
  starterOpen: boolean;
  hideTopPills?: boolean;
  onOpenScenarios: () => void;
  onTakeover: () => void;
  onHandback: () => void;
  onContinue: () => void;
  onStop: () => void;
  onOpenConnectMcp: () => void;
}

export function DemoLiveDock({
  starterOpen,
  hideTopPills = false,
  onOpenScenarios,
  onOpenConnectMcp,
}: DemoLiveDockProps) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';

  if (starterOpen || hideTopPills) {
    return null;
  }

  return (
    <div className="hi0-demo-live-dock" role="region" aria-label={isZh ? '在线体验控制' : 'Live demo controls'}>
      <div className="hi0-demo-live-pills">
        <button
          type="button"
          className="hi0-demo-live-btn hi0-demo-live-btn--secondary"
          onClick={onOpenScenarios}
        >
          <Film size={13} aria-hidden="true" />
          <span>{isZh ? '真实实跑' : 'Real Runs'}</span>
        </button>
        <button
          type="button"
          className="hi0-demo-live-btn hi0-demo-live-btn--primary"
          onClick={onOpenConnectMcp}
        >
          <Plug size={13} aria-hidden="true" />
          <span>{isZh ? '接入我的 AI' : 'Connect AI'}</span>
        </button>
      </div>
    </div>
  );
}
