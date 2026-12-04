import {
  CheckCircle2,
  Download,
  Hand,
  LoaderCircle,
  Play,
  Plug,
  RotateCcw,
  Square,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  HI0_MACOS_DOWNLOAD_URL,
  type DemoDirectorState,
  type DemoLiveChannel,
} from './demo-helpers';
import './demo-overlay.css';

export interface DemoLiveDockProps {
  state: DemoDirectorState | null;
  starterOpen: boolean;
  onOpenScenarios: () => void;
  onTakeover: () => void;
  onHandback: () => void;
  onContinue: () => void;
  onStop: () => void;
  onOpenConnectMcp: () => void;
}

function formatChannelBadge(ch: DemoLiveChannel | null): string | null {
  switch (ch) {
    case 'cdp':
      return 'CDP';
    case 'atspi':
      return 'AT-SPI2';
    case 'wayland':
      return 'Wayland';
    case 'dual':
      return 'CDP + AT-SPI2';
    default:
      return null;
  }
}

export function DemoLiveDock({
  state,
  starterOpen,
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
  const channelLabel = formatChannelBadge(state?.channel ?? null);

  return (
    <div className="hi0-demo-live-dock" role="region" aria-label={isZh ? '在线体验控制条' : 'Live demo controls'}>
      {status === 'running' || status === 'takeover_prompt' || status === 'human_takeover' ? (
        <div
          className="hi0-demo-live-bar"
          data-status={status}
        >
          <div className="hi0-demo-live-bar__info">
            {status === 'human_takeover' ? (
              <Hand size={14} className="hi0-demo-live-bar__ico hi0-demo-live-bar__ico--ok" aria-hidden="true" />
            ) : (
              <LoaderCircle size={14} className="hi0-demo-live-bar__ico hi0-spin" aria-hidden="true" />
            )}
            <div className="hi0-demo-live-bar__text">
              <div className="hi0-demo-live-bar__top">
                <span className="hi0-demo-live-bar__step">
                  {status === 'human_takeover'
                    ? isZh
                      ? '你已接管 · 直接在窗口里操作即可'
                      : 'You are in control — interact directly with the window'
                    : state?.stepText || (isZh ? '正在真实容器内执行…' : 'Running inside live container…')}
                </span>
                {channelLabel ? <span className="hi0-demo-live-bar__tag">{channelLabel}</span> : null}
                {state && state.totalSteps > 0 ? (
                  <span className="hi0-demo-live-bar__count">
                    {Math.min(state.stepIndex, state.totalSteps)}/{state.totalSteps}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="hi0-demo-live-bar__actions">
            {status === 'human_takeover' ? (
              <button
                type="button"
                className="hi0-demo-live-btn hi0-demo-live-btn--primary"
                onClick={onHandback}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>{isZh ? '交回 AI 继续' : 'Hand Back to AI'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={
                    status === 'takeover_prompt'
                      ? 'hi0-demo-live-btn hi0-demo-live-btn--primary'
                      : 'hi0-demo-live-btn hi0-demo-live-btn--secondary'
                  }
                  onClick={onTakeover}
                >
                  <Hand size={12} aria-hidden="true" />
                  <span>
                    {status === 'takeover_prompt' && state?.takeoverRemainingMs
                      ? isZh
                        ? `接管体验 (${Math.max(1, Math.ceil(state.takeoverRemainingMs / 1000))}s)`
                        : `Take Over (${Math.max(1, Math.ceil(state.takeoverRemainingMs / 1000))}s)`
                      : isZh
                        ? '接管'
                        : 'Take Over'}
                  </span>
                </button>
                {status === 'takeover_prompt' ? (
                  <button
                    type="button"
                    className="hi0-demo-live-btn hi0-demo-live-btn--ghost"
                    onClick={onContinue}
                  >
                    <span>{isZh ? '跳过等待' : 'Continue'}</span>
                  </button>
                ) : null}
              </>
            )}
            <button
              type="button"
              className="hi0-demo-live-btn hi0-demo-live-btn--icon"
              title={isZh ? '停止演示' : 'Stop demo'}
              aria-label={isZh ? '停止演示' : 'Stop demo'}
              onClick={onStop}
            >
              <Square size={11} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="hi0-demo-live-pills">
          {status === 'completed' ? (
            <div className="hi0-demo-live-done">
              <CheckCircle2 size={14} className="hi0-demo-live-bar__ico--ok" aria-hidden="true" />
              <span>
                {isZh ? '演示完成，可直接操作窗口或切换下一个' : 'Done — explore the window or try another'}
              </span>
            </div>
          ) : null}
          {!starterOpen ? (
            <button
              type="button"
              className="hi0-demo-live-btn hi0-demo-live-btn--primary"
              onClick={onOpenScenarios}
            >
              <Play size={11.5} aria-hidden="true" />
              <span>{isZh ? '4 个实景体验' : 'Live Demos'}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="hi0-demo-live-btn hi0-demo-live-btn--secondary"
            onClick={onOpenConnectMcp}
          >
            <Plug size={12} aria-hidden="true" />
            <span>{isZh ? '连我的 AI (MCP)' : 'Connect My AI'}</span>
          </button>
          {completedCount > 0 ? (
            <a
              href={HI0_MACOS_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-live-btn hi0-demo-live-btn--primary"
            >
              <Download size={12} aria-hidden="true" />
              <span>{isZh ? '下载 120 FPS 桌面版' : 'Download Desktop App'}</span>
            </a>
          ) : null}
        </div>
      )}
    </div>
  );
}
