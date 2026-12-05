import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Hand,
  Play,
  Plug,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  HI0_MACOS_DOWNLOAD_URL,
  type DemoDirectorState,
} from './demo-helpers';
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
  onHandback,
  onContinue,
  onStop,
  onOpenConnectMcp,
}: DemoLiveDockProps) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';

  const status = state?.status ?? 'idle';
  const completedCount = state?.completedIds.length ?? 0;
  const [doneDismissedAt, setDoneDismissedAt] = useState<number>(0);

  const isRunning =
    status === 'running' || status === 'takeover_prompt' || status === 'human_takeover';
  const isInteractivePrompt = status === 'takeover_prompt' || status === 'human_takeover';
  const showDoneBanner =
    status === 'completed' && !starterOpen && state?.activeScenarioId != null && doneDismissedAt < completedCount;

  useEffect(() => {
    if (isRunning) {
      setDoneDismissedAt(0);
    }
  }, [isRunning]);

  // Never render when Welcome Window is open; when Dynamic Island is expanded, only keep
  // critical takeover/handback actions visible in the top-right corner.
  if (starterOpen || (hideTopPills && !isInteractivePrompt)) {
    return null;
  }

  return (
    <div className="hi0-demo-live-dock" role="region" aria-label={isZh ? '在线体验控制' : 'Live demo controls'}>
      {isRunning ? (
        <div className="hi0-demo-top-pill" data-status={status} role="status" aria-live="polite">
          {status === 'running' ? (
            <>
              {state && state.totalSteps > 0 ? (
                <span className="hi0-demo-top-pill__count">
                  {Math.min(state.stepIndex, state.totalSteps)}/{state.totalSteps}
                </span>
              ) : null}
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--ghost"
                onClick={onStop}
              >
                <Square size={10.5} aria-hidden="true" />
                <span>{isZh ? '停止' : 'Stop'}</span>
              </button>
            </>
          ) : status === 'takeover_prompt' ? (
            <>
              <span className="hi0-demo-top-pill__hint">
                {isZh ? '可直接操作窗口' : 'Interact directly'}
              </span>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--primary"
                onClick={onTakeover}
              >
                <Hand size={12} aria-hidden="true" />
                <span>
                  {state?.takeoverRemainingMs
                    ? isZh
                      ? `接管 (${Math.max(1, Math.ceil(state.takeoverRemainingMs / 1000))}s)`
                      : `Take Over (${Math.max(1, Math.ceil(state.takeoverRemainingMs / 1000))}s)`
                    : isZh
                      ? '接管'
                      : 'Take Over'}
                </span>
              </button>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--ghost"
                onClick={onContinue}
              >
                <span>{isZh ? '继续' : 'Continue'}</span>
              </button>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--icon"
                title={isZh ? '停止演示' : 'Stop demo'}
                aria-label={isZh ? '停止演示' : 'Stop demo'}
                onClick={onStop}
              >
                <Square size={10.5} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <Hand size={13} className="hi0-demo-live-bar__ico hi0-demo-live-bar__ico--ok" aria-hidden="true" />
              <span className="hi0-demo-top-pill__hint">
                {isZh ? '你已接管' : 'In Control'}
              </span>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--primary"
                onClick={onHandback}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>{isZh ? '交回 AI' : 'Hand Back'}</span>
              </button>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--icon"
                title={isZh ? '停止演示' : 'Stop demo'}
                aria-label={isZh ? '停止演示' : 'Stop demo'}
                onClick={onStop}
              >
                <Square size={10.5} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="hi0-demo-live-pills">
          {showDoneBanner ? (
            <div className="hi0-demo-top-pill" data-status="completed" role="status" aria-live="polite">
              <CheckCircle2 size={13} className="hi0-demo-live-bar__ico hi0-demo-live-bar__ico--ok" aria-hidden="true" />
              <span className="hi0-demo-top-pill__hint">
                {isZh ? '演示完成' : 'Done'}
              </span>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--primary"
                onClick={onOpenScenarios}
              >
                <Play size={11.5} aria-hidden="true" />
                <span>{isZh ? '换下一个' : 'Next Replay'}</span>
              </button>
              <a
                href={HI0_MACOS_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hi0-demo-live-btn hi0-demo-live-btn--secondary"
              >
                <Download size={12} aria-hidden="true" />
                <span>{isZh ? '下载版' : 'Download'}</span>
              </a>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--icon"
                title={isZh ? '关闭提示' : 'Dismiss'}
                aria-label={isZh ? '关闭提示' : 'Dismiss'}
                onClick={() => setDoneDismissedAt(completedCount)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--primary"
                onClick={onOpenScenarios}
              >
                <Play size={11.5} aria-hidden="true" />
                <span>{isZh ? '实时演示' : 'Live Replays'}</span>
              </button>
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--secondary"
                onClick={onOpenConnectMcp}
              >
                <Plug size={12} aria-hidden="true" />
                <span>{isZh ? '接入我的 AI' : 'Connect AI'}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
