import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BarChart3,
  Box,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Lightbulb,
  Palette,
  Play,
  Plug,
  Rocket,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  getDemoCopy,
  getDemoLiveScenarios,
  HI0_MACOS_DOWNLOAD_URL,
  isDemoUnsupportedScenario,
  type DemoDirectorState,
  type DemoLiveScenarioCard,
  type DemoLiveScenarioId,
} from '../demo/demo-helpers';
import { BUILTIN_AGENT_META, type BuiltinClientId } from './ai-agents';
import {
  STARTER_SCENARIOS,
  type StarterScenarioDef,
  type StarterScenarioIcon,
  type StarterScenarioId,
} from './first-run-tour';

export interface ConnectedExternalClient {
  id: string;
  name: string;
  builtinClientId?: BuiltinClientId;
  color?: string;
}

export interface StarterPlaybookSheetProps {
  demoMode?: boolean;
  demoDirectorState?: DemoDirectorState | null;
  onRunDemoScenario?: (id: DemoLiveScenarioId) => void;
  onDemoUnsupported?: (reason?: string) => void;
  connectedClients: ConnectedExternalClient[];
  hasAnyConnectedClient: boolean;
  onCollapse: () => void;
  onDismiss: () => void;
  onOpenConnectAgents: () => void;
  onOpenGuide: () => void;
}

function renderDemoLiveIcon(icon: DemoLiveScenarioCard['icon'], size = 15): ReactNode {
  switch (icon) {
    case 'palette':
      return <Palette size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'image':
      return <ImageIcon size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'chart':
      return <BarChart3 size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'code':
      return <Code2 size={size} strokeWidth={1.9} aria-hidden="true" />;
  }
}

export function renderScenarioIcon(icon: StarterScenarioIcon, size = 15): ReactNode {
  switch (icon) {
    case 'palette':
      return <Palette size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'film':
      return <Film size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'rocket':
      return <Rocket size={size} strokeWidth={1.9} aria-hidden="true" />;
    case 'box':
      return <Box size={size} strokeWidth={1.9} aria-hidden="true" />;
  }
}

export function StarterPlaybookSheet({
  demoMode = false,
  demoDirectorState = null,
  onRunDemoScenario,
  onDemoUnsupported,
  connectedClients,
  hasAnyConnectedClient,
  onCollapse,
  onDismiss,
  onOpenConnectAgents,
  onOpenGuide,
}: StarterPlaybookSheetProps) {
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  const demoCopy = getDemoCopy(locale);
  const demoLiveScenarios = demoMode ? getDemoLiveScenarios(locale) : [];
  const [copiedId, setCopiedId] = useState<StarterScenarioId | null>(null);
  const [openingClientId, setOpeningClientId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyPrompt = useCallback(
    async (scenario: StarterScenarioDef) => {
      if (demoMode && isDemoUnsupportedScenario(scenario.id)) {
        onDemoUnsupported?.(demoCopy.unsupported.heavyTaskBody);
        return;
      }
      const text = t(scenario.promptKey);
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          // Ignore fallback errors
        }
      }
      setCopiedId(scenario.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId((cur) => (cur === scenario.id ? null : cur));
      }, 2800);
    },
    [demoCopy.unsupported.heavyTaskBody, demoMode, onDemoUnsupported, t],
  );

  const handleOpenClient = useCallback(
    async (clientId: BuiltinClientId) => {
      if (demoMode) {
        onOpenConnectAgents();
        return;
      }
      setOpeningClientId(clientId);
      try {
        await fetch(`/api/mcp/clients/${encodeURIComponent(clientId)}/open`, {
          method: 'POST',
        });
      } catch {
        // Ignore launch errors
      } finally {
        window.setTimeout(() => {
          setOpeningClientId((cur) => (cur === clientId ? null : cur));
        }, 600);
      }
    },
    [demoMode, onOpenConnectAgents],
  );

  const hasCopied = copiedId !== null;

  if (demoMode) {
    const completedSet = new Set(demoDirectorState?.completedIds ?? []);
    const activeId =
      demoDirectorState &&
      (demoDirectorState.status === 'running' ||
        demoDirectorState.status === 'takeover_prompt' ||
        demoDirectorState.status === 'human_takeover')
        ? demoDirectorState.activeScenarioId
        : null;

    return (
      <div className="hi0-starter-sheet" role="region" aria-label={t('tour.l1.aria')}>
        <div className="hi0-starter-sheet__lead" data-copied={false}>
          <span>
            {isZh
              ? '点一下立即看 AI 操控真实 Linux 桌面软件，随时可接管：'
              : 'Click any scenario to watch AI drive real Linux apps — Take Over anytime:'}
          </span>
        </div>

        <div className="hi0-starter-grid">
          {demoLiveScenarios.map((item) => {
            const isDone = completedSet.has(item.id);
            const isRunning = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className="hi0-starter-card"
                data-copied={isDone || isRunning}
                onClick={() => {
                  onCollapse();
                  onRunDemoScenario?.(item.id);
                }}
              >
                <span
                  className="hi0-starter-card__ico"
                  style={{ '--hi0-sc-accent': item.accent } as React.CSSProperties}
                >
                  {renderDemoLiveIcon(item.icon, 15)}
                </span>
                <span className="hi0-starter-card__copy">
                  <strong className="hi0-starter-card__title">{item.title}</strong>
                  <span className="hi0-starter-card__sub">{item.subtitle}</span>
                </span>
                <span
                  className="hi0-starter-card__badge"
                  data-copied={isDone}
                  aria-hidden="true"
                >
                  {isDone ? (
                    <Check size={13} strokeWidth={2.5} />
                  ) : (
                    <Play size={12} strokeWidth={2.2} />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="hi0-starter-sheet__bar" data-highlight={false}>
          <div className="hi0-starter-sheet__clients">
            <button
              type="button"
              className="hi0-starter-connect-btn"
              onClick={onOpenConnectAgents}
            >
              <Plug size={12} aria-hidden="true" />
              <span>{isZh ? '连我自己的 Claude Code / Codex' : 'Connect My AI (MCP)'}</span>
            </button>
            {completedSet.size > 0 ? (
              <a
                href={HI0_MACOS_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hi0-starter-client-btn"
              >
                <Download size={11.5} aria-hidden="true" />
                <span>{isZh ? '下载免费桌面版' : 'Download Desktop'}</span>
              </a>
            ) : null}
          </div>

          <div className="hi0-starter-sheet__foot-right">
            <button type="button" className="hi0-starter-link" onClick={onCollapse}>
              {t('tour.l1.collapse')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="hi0-starter-sheet" role="region" aria-label={t('tour.l1.aria')}>
      {/* Single concise line introducing Dynamic Island + copy cue */}
      <div className="hi0-starter-sheet__lead" data-copied={hasCopied}>
        <span>{hasCopied ? t('tour.l1.copiedHint') : t('tour.l1.lead')}</span>
      </div>

      {/* Ultra-clean 2x2 prompt picker — icon + short title + micro subtitle */}
      <div className="hi0-starter-grid">
        {STARTER_SCENARIOS.map((item) => {
          const isCopied = copiedId === item.id;
          const isDemoLocked = demoMode && isDemoUnsupportedScenario(item.id);
          const promptText = t(item.promptKey);
          return (
            <button
              key={item.id}
              type="button"
              className="hi0-starter-card"
              data-copied={isCopied}
              data-demo-locked={isDemoLocked ? 'true' : undefined}
              title={isDemoLocked ? demoCopy.unsupported.heavyTaskBody : promptText}
              onClick={() => void handleCopyPrompt(item)}
            >
              <span
                className="hi0-starter-card__ico"
                style={{ '--hi0-sc-accent': item.accent } as React.CSSProperties}
              >
                {renderScenarioIcon(item.icon, 15)}
              </span>
              <span className="hi0-starter-card__copy">
                <strong className="hi0-starter-card__title">{t(item.titleKey)}</strong>
                <span className="hi0-starter-card__sub">
                  {isDemoLocked ? demoCopy.unsupported.badge : t(item.descKey)}
                </span>
              </span>
              <span className="hi0-starter-card__badge" data-copied={isCopied} aria-hidden="true">
                {isDemoLocked ? (
                  <ExternalLink size={12} strokeWidth={2} />
                ) : isCopied ? (
                  <Check size={13} strokeWidth={2.5} />
                ) : (
                  <Copy size={12.5} strokeWidth={1.9} />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Single compact footer: connected AI chips on left, Tips & Dismiss on right */}
      <div className="hi0-starter-sheet__bar" data-highlight={hasCopied}>
        <div className="hi0-starter-sheet__clients">
          {connectedClients.length > 0 ? (
            connectedClients.slice(0, 3).map((client) => {
              const builtinId = client.builtinClientId;
              const meta = builtinId ? BUILTIN_AGENT_META[builtinId] : null;
              return (
                <button
                  key={client.id}
                  type="button"
                  className="hi0-starter-client-btn"
                  data-opening={openingClientId === client.id}
                  onClick={() =>
                    builtinId ? void handleOpenClient(builtinId) : onOpenConnectAgents()
                  }
                >
                  {meta ? (
                    <img
                      src={meta.iconUrl}
                      alt=""
                      width={13}
                      height={13}
                      className={
                        meta.invertIcon
                          ? 'hi0-starter-client-btn__ico hi0-starter-client-btn__ico--invert'
                          : 'hi0-starter-client-btn__ico'
                      }
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: client.color || 'var(--hi0-accent, #2474db)',
                        flexShrink: 0,
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{client.name}</span>
                  {builtinId ? <ExternalLink size={10} aria-hidden="true" /> : null}
                </button>
              );
            })
          ) : !hasAnyConnectedClient ? (
            <button
              type="button"
              className="hi0-starter-connect-btn"
              onClick={onOpenConnectAgents}
            >
              <Plug size={12} aria-hidden="true" />
              <span>{t('tour.l1.connectAi')}</span>
            </button>
          ) : null}
        </div>

        <div className="hi0-starter-sheet__foot-right">
          <button type="button" className="hi0-starter-link" onClick={onOpenGuide}>
            <Lightbulb size={12} aria-hidden="true" />
            <span>{t('apps.guide')}</span>
          </button>
          <button type="button" className="hi0-starter-link" onClick={onDismiss}>
            {t('tour.l1.dismiss')}
          </button>
        </div>
      </div>
    </div>
  );
}
