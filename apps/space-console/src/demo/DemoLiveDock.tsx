import { Film, Hand, Play, Plug, Square } from 'lucide-react';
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
  state,
  starterOpen,
  hideTopPills = false,
  onOpenScenarios,
  onTakeover,
  onContinue,
  onStop,
  onOpenConnectMcp,
}: DemoLiveDockProps) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';

  if (starterOpen || hideTopPills) {
    return null;
  }

  const isRunning = state?.status === 'running';
  const isTakeover = state?.status === 'human_takeover' || state?.status === 'takeover_prompt';

  return (
    <div className="hi0-demo-live-dock" role="region" aria-label={isZh ? '在线体验控制' : 'Live demo controls'}>
      <div className="hi0-demo-live-pills">
        {isRunning ? (
          <>
            <span className="hi0-demo-live-btn hi0-demo-live-btn--secondary hi0-demo-live-btn--status" aria-live="polite">
              <span>
                {isZh ? '回放中' : 'Replaying'} {state.stepIndex}/{state.totalSteps}
              </span>
            </span>
            <button type="button" className="hi0-demo-live-btn hi0-demo-live-btn--primary" onClick={onTakeover}>
              <Hand size={13} aria-hidden="true" />
              <span>{isZh ? '立即接管' : 'Take Over'}</span>
            </button>
            <button type="button" className="hi0-demo-live-btn hi0-demo-live-btn--secondary" onClick={onStop}>
              <Square size={11} aria-hidden="true" />
              <span>{isZh ? '停止' : 'Stop'}</span>
            </button>
          </>
        ) : isTakeover ? (
          <>
            <button type="button" className="hi0-demo-live-btn hi0-demo-live-btn--primary" onClick={onContinue}>
              <Play size={13} aria-hidden="true" />
              <span>{isZh ? '继续回放' : 'Resume Replay'}</span>
            </button>
            <button type="button" className="hi0-demo-live-btn hi0-demo-live-btn--secondary" onClick={onStop}>
              <Square size={11} aria-hidden="true" />
              <span>{isZh ? '停止' : 'Stop'}</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" className="hi0-demo-live-btn hi0-demo-live-btn--secondary" onClick={onOpenScenarios}>
              <Film size={13} aria-hidden="true" />
              <span>{isZh ? '真实回放' : 'Real Runs'}</span>
            </button>
            <button
              type="button"
              className="hi0-demo-live-btn hi0-demo-live-btn--primary"
              onClick={onOpenConnectMcp}
            >
              <Plug size={13} aria-hidden="true" />
              <span>{isZh ? '接入我的 AI' : 'Connect AI'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
