import * as React from 'react';

export type DynamicIslandState = 'ready' | 'working' | 'human' | 'locked' | 'blocked';

export interface DynamicIslandActivity {
  id: string;
  time: string;
  actor: string;
  action: string;
  status?: 'done' | 'active' | 'blocked';
}

export interface DynamicIslandOutput {
  id: string;
  label: string;
  kind?: 'file' | 'trace' | 'patch' | 'link';
  meta?: string;
  onOpen?: () => void;
}

export interface DynamicIslandProps {
  state: DynamicIslandState;
  agentName?: string;
  activeApp?: string;
  actionText?: string;
  /** Shown when state === 'blocked' to describe the intercepted agent request. */
  blockedActionText?: string;
  activities?: readonly DynamicIslandActivity[];
  outputs?: readonly DynamicIslandOutput[];
  defaultExpanded?: boolean;
  onTakeover?: () => void;
  onResumeAgent?: () => void;
  onLock?: () => void;
  onUnlock?: () => void;
  onDismissBlocked?: () => void;
  className?: string;
}

type IslandTab = 'activity' | 'outputs';

/* ── Crafted Inline Vector Icons (1.5px–1.6px geometric stroke, zero extra deps) ── */

function LiveWaveIcon({ size = 15 }: { size?: number }) {
  return (
    <span
      className="hui-island__wave"
      style={{ '--hui-wave-size': `${size}px` } as React.CSSProperties}
      aria-hidden="true"
    >
      <span className="hui-island__wave-bar hui-island__wave-bar--1" />
      <span className="hui-island__wave-bar hui-island__wave-bar--2" />
      <span className="hui-island__wave-bar hui-island__wave-bar--3" />
      <span className="hui-island__wave-bar hui-island__wave-bar--4" />
    </span>
  );
}

function ReadyStandbyIcon({ size = 15 }: { size?: number }) {
  return (
    <svg className="hui-island__standby" width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle
        className="hui-island__standby-ring"
        cx="9"
        cy="9"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle cx="9" cy="9" r="2.75" fill="currentColor" />
    </svg>
  );
}

function HandIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M13.5 8.6V5.5a1.1 1.1 0 1 0-2.2 0v2.1M11.3 7.6V4.1a1.1 1.1 0 1 0-2.2 0v3.5M9.1 7.6V4.8a1.1 1.1 0 1 0-2.2 0v4.9l-.95-.95a1.12 1.12 0 0 0-1.58 1.58l2.58 2.97A4.1 4.1 0 0 0 10.05 15h.35a3.6 3.6 0 0 0 3.6-3.6V7.9a1.1 1.1 0 0 0-1.1-1.1h-.4"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShieldLockIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 2.3L14.2 4.35V8.65C14.2 12.05 11.95 14.65 9 15.7C6.05 14.65 3.8 12.05 3.8 8.65V4.35L9 2.3Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M6.8 9.05L8.25 10.5L11.35 7.4"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BlockedShieldIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 2.3L14.2 4.35V8.65C14.2 12.05 11.95 14.65 9 15.7C6.05 14.65 3.8 12.05 3.8 8.65V4.35L9 2.3Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M9 6.35V9.6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <circle cx="9" cy="11.9" r="0.9" fill="currentColor" />
    </svg>
  );
}

function StateGlyph({ state, size = 15 }: { state: DynamicIslandState; size?: number }) {
  if (state === 'working') return <LiveWaveIcon size={size} />;
  if (state === 'human') return <HandIcon size={size} />;
  if (state === 'locked') return <ShieldLockIcon size={size} />;
  if (state === 'blocked') return <BlockedShieldIcon size={size} />;
  return <ReadyStandbyIcon size={size} />;
}

function TabIcon({ tab }: { tab: IslandTab }) {
  if (tab === 'activity') {
    return (
      <svg width="13.5" height="13.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M2 8.5h2.5l1.75-4.25 3.25 7.5 1.85-3.25H14"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="13.5" height="13.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3 4.75A1.75 1.75 0 0 1 4.75 3h6.5A1.75 1.75 0 0 1 13 4.75v6.5A1.75 1.75 0 0 1 11.25 13h-6.5A1.75 1.75 0 0 1 3 11.25v-6.5Z"
        stroke="currentColor"
        strokeWidth="1.45"
      />
      <path
        d="M3 9.25h2.75l1 1.35h2.5l1-1.35H13"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function OutputKindIcon({ kind = 'file' }: { kind?: DynamicIslandOutput['kind'] }) {
  if (kind === 'trace') {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="2.25" y="3.25" width="11.5" height="9.5" rx="2.25" stroke="currentColor" strokeWidth="1.4" />
        <path d="M6.75 6.1L10.25 8L6.75 9.9V6.1Z" fill="currentColor" />
      </svg>
    );
  }
  if (kind === 'patch') {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M5.5 5L2.75 8L5.5 11M10.5 5L13.25 8L10.5 11M8.75 3.75L7.25 12.25"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'link') {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M6.75 9.25l2.5-2.5M6.25 11.25l-1 1a2.12 2.12 0 0 1-3-3l1-1M9.75 4.75l1-1a2.12 2.12 0 1 1 3 3l-1 1"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4.25 2.75h4.8L12.25 6v7.25a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-9.5a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8.75 2.75V6.25h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function StepStatusIcon({ status }: { status: 'done' | 'active' | 'blocked' }) {
  if (status === 'done') {
    return (
      <svg className="hui-island__step-ico hui-island__step-ico--done" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <path d="M3.5 7.2L5.9 9.6L10.6 4.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === 'blocked') {
    return (
      <svg className="hui-island__step-ico hui-island__step-ico--blocked" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <path d="M7 2.2L11 3.8V7c0 2.35-1.65 4.25-4 4.95C4.65 11.25 3 9.35 3 7V3.8L7 2.2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }
  return <span className="hui-island__step-spinner" aria-hidden="true" />;
}

function DismissIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3.2 3.2L8.8 8.8M8.8 3.2L3.2 8.8" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={['hui-island__chev', open ? 'hui-island__chev--open' : ''].filter(Boolean).join(' ')}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 4.5L6 7.5L9 4.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DynamicIsland({
  state,
  agentName = 'Antigravity',
  activeApp = 'Space',
  actionText = '',
  blockedActionText = 'Requested desktop input',
  activities = [],
  outputs = [],
  defaultExpanded = false,
  onTakeover,
  onResumeAgent,
  onLock,
  onUnlock,
  onDismissBlocked,
  className,
}: DynamicIslandProps) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const [tab, setTab] = React.useState<IslandTab>('activity');

  const statusTitle =
    state === 'blocked'
      ? agentName
      : state === 'working'
        ? `${agentName} · ${activeApp}`
        : state === 'human'
          ? 'Human Control'
          : state === 'locked'
            ? 'Locked'
            : 'Hi0 · Ready';

  const barSub =
    state === 'blocked'
      ? blockedActionText
      : state === 'working'
        ? actionText
        : '';

  const hasQuickAction =
    (state === 'blocked' && (Boolean(onUnlock) || Boolean(onDismissBlocked))) ||
    (state === 'working' && Boolean(onTakeover)) ||
    (state === 'human' && (Boolean(onResumeAgent) || Boolean(onLock))) ||
    (state === 'locked' && Boolean(onUnlock)) ||
    (state === 'ready' && Boolean(onLock));

  return (
    <div
      className={[
        'hui-island',
        `hui-island--${state}`,
        expanded ? 'hui-island--open' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      data-state={state}
      data-expanded={expanded}
    >
      <div className="hui-island__shell">
        {/* Floating Capsule Top Bar — All quick controls live here */}
        <div className={['hui-island__bar', hasQuickAction ? 'hui-island__bar--cta' : ''].filter(Boolean).join(' ')}>
          <button
            type="button"
            className="hui-island__main"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className={`hui-island__badge hui-island__badge--${state}`}>
              <StateGlyph state={state} size={14} />
            </span>
            <span className="hui-island__label">{statusTitle}</span>
            {barSub ? <span className="hui-island__sub">{barSub}</span> : null}
            <ChevronIcon open={expanded} />
          </button>

          {hasQuickAction ? (
            <div className="hui-island__actions">
              {state === 'blocked' ? (
                <>
                  {onUnlock ? (
                    <button type="button" className="hui-island__cta hui-island__cta--amber" onClick={onUnlock}>
                      Unlock
                    </button>
                  ) : null}
                  {onDismissBlocked ? (
                    <button
                      type="button"
                      className="hui-island__icon-btn"
                      aria-label="Dismiss request"
                      onClick={onDismissBlocked}
                    >
                      <DismissIcon />
                    </button>
                  ) : null}
                </>
              ) : null}

              {state === 'working' && onTakeover ? (
                <button type="button" className="hui-island__cta" onClick={onTakeover}>
                  Stop
                </button>
              ) : null}

              {state === 'human' && onResumeAgent ? (
                <button type="button" className="hui-island__cta" onClick={onResumeAgent}>
                  Hand Back
                </button>
              ) : state === 'human' && onLock ? (
                <button type="button" className="hui-island__cta" onClick={onLock}>
                  Lock
                </button>
              ) : null}

              {state === 'locked' && onUnlock ? (
                <button type="button" className="hui-island__cta" onClick={onUnlock}>
                  Unlock
                </button>
              ) : null}

              {state === 'ready' && onLock ? (
                <button type="button" className="hui-island__cta" onClick={onLock}>
                  Lock
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Unified Morphing Sheet — Real 2-Tab Structure: Activity & Outputs */}
        <div className="hui-island__sheet" data-open={expanded} role="region" aria-label="Island panel">
          <div className="hui-island__sheet-inner">
            <div className="hui-island__panel">
              <div className="hui-island__tabs" role="tablist" aria-label="Island sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'activity'}
                  className="hui-island__tab"
                  data-active={tab === 'activity'}
                  onClick={() => setTab('activity')}
                >
                  <TabIcon tab="activity" />
                  <span>Activity</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'outputs'}
                  className="hui-island__tab"
                  data-active={tab === 'outputs'}
                  onClick={() => setTab('outputs')}
                >
                  <TabIcon tab="outputs" />
                  <span>Outputs</span>
                  {outputs.length > 0 ? <span className="hui-island__tab-count">{outputs.length}</span> : null}
                </button>
              </div>

              {tab === 'activity' ? (
                <div className="hui-island__panel-grid">
                  {/* Live Execution Hero Card — Tinted Circular Icon Well */}
                  <div className="hui-island__tile hui-island__event-card">
                    <span className={`hui-island__orb hui-island__orb--${state}`} aria-hidden="true">
                      <StateGlyph state={state} size={18} />
                    </span>
                    <div className="hui-island__event-body">
                      <div className="hui-island__event-title">
                        {state === 'blocked'
                          ? `${agentName} was paused`
                          : state === 'working'
                            ? `${agentName} in ${activeApp}`
                            : state === 'human'
                              ? 'You have control'
                              : state === 'locked'
                                ? 'Space is locked'
                                : 'Space is ready'}
                      </div>
                      <div className="hui-island__event-sub">
                        {state === 'blocked'
                          ? blockedActionText
                          : state === 'working'
                            ? actionText || 'Operating desktop via MCP'
                            : state === 'human'
                              ? 'Agent paused while you use the desktop'
                              : state === 'locked'
                                ? 'Agent input blocked until you unlock'
                                : 'Listening for authorized agents'}
                      </div>
                    </div>
                  </div>

                  {/* Execution & Activity Flow Tile */}
                  <div className="hui-island__tile">
                    {activities.length > 0 ? (
                      <ol className="hui-island__list">
                        {activities.map((item, idx) => {
                          const stepStatus =
                            item.status ??
                            (state === 'blocked' && idx === activities.length - 1
                              ? 'blocked'
                              : idx === activities.length - 1 && state === 'working'
                                ? 'active'
                                : 'done');
                          return (
                            <li key={item.id} className="hui-island__row">
                              <StepStatusIcon status={stepStatus} />
                              <span className="hui-island__time">{item.time}</span>
                              <span className="hui-island__actor">{item.actor}</span>
                              <span className="hui-island__act">{item.action}</span>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <div className="hui-island__empty">No recent activity.</div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="hui-island__outputs">
                  {outputs.length > 0 ? (
                    outputs.map((out) => {
                      const content = (
                        <>
                          <span className={`hui-island__output-icon hui-island__output-icon--${out.kind ?? 'file'}`}>
                            <OutputKindIcon kind={out.kind} />
                          </span>
                          <span className="hui-island__output-main">
                            <span className="hui-island__output-label">{out.label}</span>
                            {out.meta ? <span className="hui-island__output-meta">{out.meta}</span> : null}
                          </span>
                          <span className="hui-island__output-arrow" aria-hidden="true">↗</span>
                        </>
                      );
                      return out.onOpen ? (
                        <button
                          key={out.id}
                          type="button"
                          className="hui-island__output-row hui-island__output-row--interactive"
                          onClick={out.onOpen}
                        >
                          {content}
                        </button>
                      ) : (
                        <div key={out.id} className="hui-island__output-row">
                          {content}
                        </div>
                      );
                    })
                  ) : (
                    <div className="hui-island__tile">
                      <div className="hui-island__empty">No outputs yet.</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Whisper-Thin Luminous Thread along bottom edge when Working or Blocked */}
        {state === 'working' || state === 'blocked' ? (
          <span className={`hui-island__thread hui-island__thread--${state}`} aria-hidden="true" />
        ) : null}
      </div>
    </div>
  );
}
