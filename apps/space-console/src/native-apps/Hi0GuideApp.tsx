import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  FolderOpen,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  Pin,
  Plug,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { MacScrollArea } from '../components/MacScrollArea';
import { SystemLauncherIcon, SystemStoreIcon } from '../AppIcon';
import { useI18n, type MessageKey } from '../i18n';
import { getDemoCopy, isDemoUnsupportedScenario } from '../demo/demo-helpers';
import {
  STARTER_SCENARIOS,
  type StarterScenarioId,
} from '../onboarding/first-run-tour';
import { renderScenarioIcon } from '../onboarding/StarterPlaybookSheet';

export type GuideActionId =
  | 'open-settings'
  | 'open-connect-agents'
  | 'open-security'
  | 'open-launcher'
  | 'open-store'
  | 'open-files'
  | 'open-activity'
  | 'open-onboarding'
  | 'restart-desktop-tour'
  | 'open-finder';

export interface Hi0GuideAppProps {
  demoMode?: boolean;
  onDemoUnsupported?: (reason?: string) => void;
  onAction: (action: GuideActionId) => void;
}

type IllustrationId =
  | 'second-os'
  | 'handoff'
  | 'island'
  | 'mcp-connect'
  | 'os-users'
  | 'live-stage'
  | 'window-capsule'
  | 'launchpad-store'
  | 'outputs-stack'
  | 'sandbox'
  | 'lock-safety'
  | 'space-dir'
  | 'shortcuts';

interface GuideTipDef {
  id: string;
  titleKey: MessageKey;
  summaryKey: MessageKey;
  detailKey: MessageKey;
  illustration: IllustrationId;
  actionLabelKey?: MessageKey;
  actionId?: GuideActionId;
}

interface GuideCollectionDef {
  id: string;
  titleKey: MessageKey;
  subtitleKey: MessageKey;
  accent: string;
  icon: 'sparkles' | 'plug' | 'layout' | 'shield' | 'keyboard';
  tips: GuideTipDef[];
}

interface GuideTip {
  id: string;
  title: string;
  summary: string;
  detail: string;
  illustration: IllustrationId;
  actionLabel?: string;
  actionId?: GuideActionId;
}

interface GuideCollection {
  id: string;
  title: string;
  subtitle: string;
  accent: string;
  icon: 'sparkles' | 'plug' | 'layout' | 'shield' | 'keyboard';
  tips: GuideTip[];
}

const COLLECTION_DEFS: GuideCollectionDef[] = [
  {
    id: 'welcome',
    titleKey: 'guide.col.welcome.title',
    subtitleKey: 'guide.col.welcome.subtitle',
    accent: '#2885f0',
    icon: 'sparkles',
    tips: [
      {
        id: 'second-os',
        titleKey: 'guide.tip.secondOs.title',
        summaryKey: 'guide.tip.secondOs.summary',
        detailKey: 'guide.tip.secondOs.detail',
        illustration: 'second-os',
        actionLabelKey: 'guide.replayTourBtn',
        actionId: 'restart-desktop-tour',
      },
      {
        id: 'handoff',
        titleKey: 'guide.tip.handoff.title',
        summaryKey: 'guide.tip.handoff.summary',
        detailKey: 'guide.tip.handoff.detail',
        illustration: 'handoff',
      },
      {
        id: 'island',
        titleKey: 'guide.tip.island.title',
        summaryKey: 'guide.tip.island.summary',
        detailKey: 'guide.tip.island.detail',
        illustration: 'island',
        actionLabelKey: 'guide.tip.island.action',
        actionId: 'open-activity',
      },
    ],
  },
  {
    id: 'agents',
    titleKey: 'guide.col.agents.title',
    subtitleKey: 'guide.col.agents.subtitle',
    accent: '#1fa854',
    icon: 'plug',
    tips: [
      {
        id: 'mcp-connect',
        titleKey: 'guide.tip.mcpConnect.title',
        summaryKey: 'guide.tip.mcpConnect.summary',
        detailKey: 'guide.tip.mcpConnect.detail',
        illustration: 'mcp-connect',
        actionLabelKey: 'guide.tip.mcpConnect.action',
        actionId: 'open-connect-agents',
      },
      {
        id: 'os-users',
        titleKey: 'guide.tip.osUsers.title',
        summaryKey: 'guide.tip.osUsers.summary',
        detailKey: 'guide.tip.osUsers.detail',
        illustration: 'os-users',
        actionLabelKey: 'guide.tip.osUsers.action',
        actionId: 'open-connect-agents',
      },
      {
        id: 'live-stage',
        titleKey: 'guide.tip.liveStage.title',
        summaryKey: 'guide.tip.liveStage.summary',
        detailKey: 'guide.tip.liveStage.detail',
        illustration: 'live-stage',
        actionLabelKey: 'guide.tip.liveStage.action',
        actionId: 'open-activity',
      },
    ],
  },
  {
    id: 'workspace',
    titleKey: 'guide.col.workspace.title',
    subtitleKey: 'guide.col.workspace.subtitle',
    accent: '#6366f1',
    icon: 'layout',
    tips: [
      {
        id: 'window-capsule',
        titleKey: 'guide.tip.windowCapsule.title',
        summaryKey: 'guide.tip.windowCapsule.summary',
        detailKey: 'guide.tip.windowCapsule.detail',
        illustration: 'window-capsule',
      },
      {
        id: 'launchpad-store',
        titleKey: 'guide.tip.launchpadStore.title',
        summaryKey: 'guide.tip.launchpadStore.summary',
        detailKey: 'guide.tip.launchpadStore.detail',
        illustration: 'launchpad-store',
        actionLabelKey: 'guide.tip.launchpadStore.action',
        actionId: 'open-store',
      },
      {
        id: 'outputs-stack',
        titleKey: 'guide.tip.outputsStack.title',
        summaryKey: 'guide.tip.outputsStack.summary',
        detailKey: 'guide.tip.outputsStack.detail',
        illustration: 'outputs-stack',
        actionLabelKey: 'guide.tip.outputsStack.action',
        actionId: 'open-files',
      },
    ],
  },
  {
    id: 'security',
    titleKey: 'guide.col.security.title',
    subtitleKey: 'guide.col.security.subtitle',
    accent: '#d98218',
    icon: 'shield',
    tips: [
      {
        id: 'sandbox',
        titleKey: 'guide.tip.sandbox.title',
        summaryKey: 'guide.tip.sandbox.summary',
        detailKey: 'guide.tip.sandbox.detail',
        illustration: 'sandbox',
        actionLabelKey: 'guide.tip.sandbox.action',
        actionId: 'open-security',
      },
      {
        id: 'lock-safety',
        titleKey: 'guide.tip.lockSafety.title',
        summaryKey: 'guide.tip.lockSafety.summary',
        detailKey: 'guide.tip.lockSafety.detail',
        illustration: 'lock-safety',
      },
      {
        id: 'space-dir',
        titleKey: 'guide.tip.spaceDir.title',
        summaryKey: 'guide.tip.spaceDir.summary',
        detailKey: 'guide.tip.spaceDir.detail',
        illustration: 'space-dir',
        actionLabelKey: 'guide.tip.spaceDir.action',
        actionId: 'open-finder',
      },
    ],
  },
  {
    id: 'shortcuts',
    titleKey: 'guide.col.shortcuts.title',
    subtitleKey: 'guide.col.shortcuts.subtitle',
    accent: '#9333ea',
    icon: 'keyboard',
    tips: [
      {
        id: 'shortcuts',
        titleKey: 'guide.tip.shortcuts.title',
        summaryKey: 'guide.tip.shortcuts.summary',
        detailKey: 'guide.tip.shortcuts.detail',
        illustration: 'shortcuts',
        actionLabelKey: 'guide.tip.shortcuts.action',
        actionId: 'open-launcher',
      },
    ],
  },
];

function CollectionGlyph({ icon }: { icon: GuideCollection['icon'] }) {
  switch (icon) {
    case 'sparkles':
      return <Compass size={14} aria-hidden="true" />;
    case 'plug':
      return <Plug size={14} aria-hidden="true" />;
    case 'layout':
      return <LayoutGrid size={14} aria-hidden="true" />;
    case 'shield':
      return <ShieldCheck size={14} aria-hidden="true" />;
    case 'keyboard':
      return <Keyboard size={14} aria-hidden="true" />;
  }
}

function GuideIllustration({ kind, accent }: { kind: IllustrationId; accent: string }) {
  const { t } = useI18n();
  switch (kind) {
    case 'second-os':
      return (
        <div className="hi0-guide-art hi0-guide-art--second-os" aria-hidden="true">
          <div className="hi0-guide-mini-screen">
            <span className="hi0-guide-mini-pill" />
            <div className="hi0-guide-mini-win">
              <div className="hi0-guide-mini-winbar">
                <i />
                <i />
                <i />
              </div>
              <div className="hi0-guide-mini-lines">
                <span style={{ width: '62%' }} />
                <span style={{ width: '84%' }} />
                <span style={{ width: '48%' }} />
              </div>
            </div>
            <div className="hi0-guide-mini-dock">
              <i />
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      );
    case 'handoff':
      return (
        <div className="hi0-guide-art hi0-guide-art--handoff" aria-hidden="true">
          <div className="hi0-guide-chip-pair">
            <span className="hi0-guide-demo-pill hi0-guide-demo-pill--agent">
              <i className="hi0-guide-demo-dot" />
              {t('guide.art.agentActive')}
            </span>
            <ArrowRight size={15} className="hi0-guide-demo-arrow" />
            <span className="hi0-guide-demo-pill hi0-guide-demo-pill--human">
              <i className="hi0-guide-demo-dot" />
              {t('guide.art.humanControl')}
            </span>
          </div>
        </div>
      );
    case 'island':
      return (
        <div className="hi0-guide-art hi0-guide-art--island" aria-hidden="true">
          <div className="hi0-guide-demo-island">
            <span className="hi0-guide-demo-dot hi0-guide-demo-dot--ok" />
            <span>{t('guide.art.agentActive')}</span>
            <span className="hi0-guide-demo-cta">{t('guide.art.takeOver')}</span>
          </div>
          <div className="hi0-guide-demo-drawer">
            <span className="hi0-guide-demo-tab hi0-guide-demo-tab--on">{t('guide.art.activityTab')}</span>
            <span className="hi0-guide-demo-tab">{t('guide.art.outputsTab')}</span>
          </div>
        </div>
      );
    case 'mcp-connect':
      return (
        <div className="hi0-guide-art hi0-guide-art--mcp" aria-hidden="true">
          <div className="hi0-guide-nodes">
            <span className="hi0-guide-node">Claude</span>
            <span className="hi0-guide-node">Grok Build</span>
            <span className="hi0-guide-node hi0-guide-node--hub" style={{ borderColor: accent }}>
              Hi0 MCP
            </span>
            <span className="hi0-guide-node">Codex</span>
          </div>
        </div>
      );
    case 'os-users':
      return (
        <div className="hi0-guide-art hi0-guide-art--users" aria-hidden="true">
          <div className="hi0-guide-user-cards">
            <div className="hi0-guide-user-pill">
              <i style={{ background: '#e07a52' }} />
              <span>users/claude</span>
            </div>
            <div className="hi0-guide-user-pill">
              <i style={{ background: '#3888f0' }} />
              <span>users/cursor</span>
            </div>
            <div className="hi0-guide-user-pill">
              <i style={{ background: '#14b8a6' }} />
              <span>users/antigravity</span>
            </div>
          </div>
        </div>
      );
    case 'live-stage':
      return (
        <div className="hi0-guide-art hi0-guide-art--stage" aria-hidden="true">
          <div className="hi0-guide-stage-cards">
            <div className="hi0-guide-stage-card hi0-guide-stage-card--side" />
            <div className="hi0-guide-stage-card hi0-guide-stage-card--main">
              <span className="hi0-guide-stage-badge">{t('guide.art.agentBadge')}</span>
            </div>
            <div className="hi0-guide-stage-card hi0-guide-stage-card--side" />
          </div>
          <div className="hi0-guide-stage-bar">{t('guide.art.liveStageCaption')}</div>
        </div>
      );
    case 'window-capsule':
      return (
        <div className="hi0-guide-art hi0-guide-art--snap" aria-hidden="true">
          <div className="hi0-guide-snap-frame">
            <div className="hi0-guide-snap-half hi0-guide-snap-half--on" />
            <div className="hi0-guide-snap-half" />
          </div>
          <div className="hi0-guide-snap-pill">
            <span className="hi0-guide-snap-icon" data-active="true">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="1.5" y="2.25" width="11" height="9.5" rx="2" stroke="currentColor" strokeWidth="1.25" />
                <rect x="2.75" y="3.5" width="4" height="7" rx="1" fill="currentColor" />
              </svg>
            </span>
            <span className="hi0-guide-snap-icon">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="1.5" y="2.25" width="11" height="9.5" rx="2" stroke="currentColor" strokeWidth="1.25" />
                <rect x="7.25" y="3.5" width="4" height="7" rx="1" fill="currentColor" />
              </svg>
            </span>
            <i className="hi0-guide-snap-sep" />
            <span className="hi0-guide-snap-icon">
              <Pin size={12.5} strokeWidth={1.8} />
            </span>
          </div>
        </div>
      );
    case 'launchpad-store':
      return (
        <div className="hi0-guide-art hi0-guide-art--grid" aria-hidden="true">
          <div className="hi0-guide-real-icons">
            <div className="hi0-guide-real-icon-tile">
              <SystemLauncherIcon size={44} />
              <span>{t('dock.launchpad')}</span>
            </div>
            <div className="hi0-guide-real-icon-tile">
              <SystemStoreIcon size={44} />
              <span>{t('catalog.app.store')}</span>
            </div>
          </div>
        </div>
      );
    case 'outputs-stack':
      return (
        <div className="hi0-guide-art hi0-guide-art--stack" aria-hidden="true">
          <div className="hi0-guide-stack-fan">
            <div className="hi0-guide-stack-sheet hi0-guide-stack-sheet--back" />
            <div className="hi0-guide-stack-sheet hi0-guide-stack-sheet--mid" />
            <div className="hi0-guide-stack-sheet hi0-guide-stack-sheet--front">
              <span>report.md</span>
            </div>
          </div>
        </div>
      );
    case 'sandbox':
      return (
        <div className="hi0-guide-art hi0-guide-art--shield" aria-hidden="true">
          <div className="hi0-guide-shield-ring">
            <ShieldCheck size={32} strokeWidth={1.8} />
          </div>
          <span className="hi0-guide-shield-tag">{t('guide.art.sandboxTag')}</span>
        </div>
      );
    case 'lock-safety':
      return (
        <div className="hi0-guide-art hi0-guide-art--lock" aria-hidden="true">
          <div className="hi0-guide-lock-pill">
            <span className="hi0-guide-demo-dot hi0-guide-demo-dot--amber" />
            <span>{t('guide.art.lockTag')}</span>
          </div>
        </div>
      );
    case 'space-dir':
      return (
        <div className="hi0-guide-art hi0-guide-art--dir" aria-hidden="true">
          <div className="hi0-guide-dir-pill">
            <FolderOpen size={20} />
            <span>~/Hi0 Space/out</span>
          </div>
        </div>
      );
    case 'shortcuts':
      return (
        <div className="hi0-guide-art hi0-guide-art--keys" aria-hidden="true">
          <div className="hi0-guide-shortcut-list">
            <div>
              <kbd>⌘</kbd>
              <kbd>R</kbd>
              <span>{t('guide.art.shortcutRefresh')}</span>
            </div>
            <div>
              <kbd>Esc</kbd>
              <span>{t('guide.art.shortcutDismiss')}</span>
            </div>
            <div>
              <kbd>{t('guide.art.shortcutDoubleClickKey')}</kbd>
              <span>{t('guide.art.shortcutDoubleClickDesc')}</span>
            </div>
            <div>
              <kbd>{t('guide.art.shortcutDragEdgeKey')}</kbd>
              <span>{t('guide.art.shortcutDragEdgeDesc')}</span>
            </div>
          </div>
        </div>
      );
  }
}

const STARTER_COLLECTION_ID = 'starter-scenarios';

export function Hi0GuideApp({ demoMode = false, onDemoUnsupported, onAction }: Hi0GuideAppProps) {
  const { t, tp, locale } = useI18n();
  const demoCopy = getDemoCopy(locale);
  const [collectionId, setCollectionId] = useState<string>(COLLECTION_DEFS[0].id);
  const [tipIndex, setTipIndex] = useState<number>(0);
  const [query, setQuery] = useState<string>('');
  const [copiedScenarioId, setCopiedScenarioId] = useState<StarterScenarioId | null>(null);

  const handleCopyScenario = async (id: StarterScenarioId, prompt: string) => {
    if (demoMode && isDemoUnsupportedScenario(id)) {
      onDemoUnsupported?.(demoCopy.unsupported.heavyTaskBody);
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // Ignore restricted clipboard environments
    }
    setCopiedScenarioId(id);
    window.setTimeout(() => {
      setCopiedScenarioId((cur) => (cur === id ? null : cur));
    }, 2400);
  };

  const collections = useMemo<GuideCollection[]>(
    () =>
      COLLECTION_DEFS.map((col) => ({
        id: col.id,
        title: t(col.titleKey),
        subtitle: t(col.subtitleKey),
        accent: col.accent,
        icon: col.icon,
        tips: col.tips.map((tip) => ({
          id: tip.id,
          title: t(tip.titleKey),
          summary: t(tip.summaryKey),
          detail: t(tip.detailKey),
          illustration: tip.illustration,
          actionLabel: tip.actionLabelKey ? t(tip.actionLabelKey) : undefined,
          actionId: tip.actionId,
        })),
      })),
    [t],
  );

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === collectionId) ?? collections[0],
    [collectionId, collections],
  );

  const safeIndex = Math.min(tipIndex, Math.max(0, activeCollection.tips.length - 1));
  const activeTip = activeCollection.tips[safeIndex];

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: Array<
      | { kind: 'tip'; collection: GuideCollection; tip: GuideTip; index: number }
      | { kind: 'scenario'; id: StarterScenarioId; title: string; summary: string; accent: string }
    > = [];
    for (const sc of STARTER_SCENARIOS) {
      const title = t(sc.titleKey);
      const desc = t(sc.descKey);
      const prompt = t(sc.promptKey);
      const tag = t(sc.tagKey);
      if (`${title} ${desc} ${prompt} ${tag}`.toLowerCase().includes(q)) {
        hits.push({ kind: 'scenario', id: sc.id, title, summary: desc, accent: sc.accent });
      }
    }
    for (const col of collections) {
      col.tips.forEach((tip, index) => {
        const hay = `${col.title} ${col.subtitle} ${tip.title} ${tip.summary} ${tip.detail}`.toLowerCase();
        if (hay.includes(q)) {
          hits.push({ kind: 'tip', collection: col, tip, index });
        }
      });
    }
    return hits;
  }, [query, collections, t]);

  const selectCollection = (id: string) => {
    setQuery('');
    setCollectionId(id);
    setTipIndex(0);
  };

  return (
    <div className="hi0-guide-app">
      {/* Sidebar: Collections + Search */}
      <aside className="hi0-guide-sidebar" aria-label={t('guide.sidebarAria')}>
        <div className="hi0-guide-search">
          <Search size={13} className="hi0-guide-search__icon" aria-hidden="true" />
          <input
            type="text"
            className="hi0-guide-search__input"
            placeholder={t('guide.searchPlaceholder')}
            aria-label={t('guide.searchPlaceholder')}
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          {query ? (
            <button
              type="button"
              className="hi0-guide-search__clear"
              aria-label={t('guide.clearSearchAria')}
              onClick={() => setQuery('')}
            >
              <X size={11} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <MacScrollArea className="hi0-guide-nav-scroll">
          <nav className="hi0-guide-nav">
            {collections.map((col, idx) => {
              const active = !query.trim() && collectionId === col.id;
              return (
                <div key={col.id} className="hi0-guide-nav__slot">
                  <button
                    type="button"
                    className="hi0-guide-nav__item"
                    data-active={active}
                    onClick={() => selectCollection(col.id)}
                  >
                    <span className="hi0-guide-nav__badge" style={{ background: col.accent }}>
                      <CollectionGlyph icon={col.icon} />
                    </span>
                    <span className="hi0-guide-nav__text">
                      <strong>{col.title}</strong>
                    </span>
                    <span className="hi0-guide-nav__count">{col.tips.length}</span>
                  </button>
                  {idx === 0 ? (
                    <button
                      type="button"
                      className="hi0-guide-nav__item"
                      data-active={!query.trim() && collectionId === STARTER_COLLECTION_ID}
                      onClick={() => selectCollection(STARTER_COLLECTION_ID)}
                    >
                      <span className="hi0-guide-nav__badge" style={{ background: '#1868c4' }}>
                        <Sparkles size={14} aria-hidden="true" />
                      </span>
                      <span className="hi0-guide-nav__text">
                        <strong>{t('guide.col.scenarios.title')}</strong>
                      </span>
                      <span className="hi0-guide-nav__count">{STARTER_SCENARIOS.length}</span>
                    </button>
                  ) : null}
                </div>
              );
            })}
          </nav>
        </MacScrollArea>
      </aside>

      {/* Main Editorial Stage */}
      <MacScrollArea className="hi0-guide-main-scroll">
        <div className="hi0-guide-main">
          {query.trim() ? (
            <div className="hi0-guide-search-results">
              <div className="hi0-guide-head">
                <h2>{t('guide.searchResults')}</h2>
                <span>{tp('guide.searchResultsCount', searchResults.length)}</span>
              </div>
              {searchResults.length > 0 ? (
                <div className="hi0-guide-result-list">
                  {searchResults.map((hit) =>
                    hit.kind === 'scenario' ? (
                      <button
                        key={`scenario-${hit.id}`}
                        type="button"
                        className="hi0-guide-result-row"
                        onClick={() => {
                          setQuery('');
                          setCollectionId(STARTER_COLLECTION_ID);
                        }}
                      >
                        <span
                          className="hi0-guide-nav__badge"
                          style={{ background: hit.accent }}
                        >
                          <Sparkles size={14} aria-hidden="true" />
                        </span>
                        <span className="hi0-guide-result-row__body">
                          <strong>{hit.title}</strong>
                          <span>{hit.summary}</span>
                        </span>
                        <ChevronRight size={14} className="hi0-guide-result-row__chev" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        key={`${hit.collection.id}-${hit.tip.id}`}
                        type="button"
                        className="hi0-guide-result-row"
                        onClick={() => {
                          setQuery('');
                          setCollectionId(hit.collection.id);
                          setTipIndex(hit.index);
                        }}
                      >
                        <span
                          className="hi0-guide-nav__badge"
                          style={{ background: hit.collection.accent }}
                        >
                          <CollectionGlyph icon={hit.collection.icon} />
                        </span>
                        <span className="hi0-guide-result-row__body">
                          <strong>{hit.tip.title}</strong>
                          <span>{hit.tip.summary}</span>
                        </span>
                        <ChevronRight size={14} className="hi0-guide-result-row__chev" aria-hidden="true" />
                      </button>
                    ),
                  )}
                </div>
              ) : (
                <div className="hi0-guide-empty">
                  <Lightbulb size={20} aria-hidden="true" />
                  <span>{t('guide.searchEmpty')}</span>
                </div>
              )}
            </div>
          ) : collectionId === STARTER_COLLECTION_ID ? (
            <div className="hi0-guide-scenarios">
              <div className="hi0-guide-head">
                <div className="hi0-guide-head__title-row">
                  <span className="hi0-guide-head__badge" style={{ background: '#1868c4' }}>
                    <Sparkles size={14} aria-hidden="true" />
                  </span>
                  <div>
                    <h2>{t('guide.col.scenarios.title')}</h2>
                    <p>{t('guide.col.scenarios.subtitle')}</p>
                  </div>
                </div>
              </div>

              <div className="hi0-guide-prompt-list">
                {STARTER_SCENARIOS.map((item) => {
                  const prompt = t(item.promptKey);
                  const copied = copiedScenarioId === item.id;
                  return (
                    <article key={item.id} className="hi0-guide-prompt-row" data-copied={copied}>
                      <div className="hi0-guide-prompt-row__head">
                        <span
                          className="hi0-guide-prompt-row__ico"
                          style={{ '--hi0-sc-accent': item.accent } as React.CSSProperties}
                        >
                          {renderScenarioIcon(item.icon, 15)}
                        </span>
                        <strong className="hi0-guide-prompt-row__title">{t(item.titleKey)}</strong>
                        <span className="hi0-guide-prompt-row__tag">{t(item.tagKey)}</span>
                        <button
                          type="button"
                          className="hi0-guide-prompt-row__copy"
                          data-copied={copied}
                          onClick={() => void handleCopyScenario(item.id, prompt)}
                        >
                          {copied ? (
                            <>
                              <Check size={12.5} strokeWidth={2.5} aria-hidden="true" />
                              <span>{t('common.copied')}</span>
                            </>
                          ) : (
                            <>
                              <Copy size={12.5} strokeWidth={2} aria-hidden="true" />
                              <span>{t('common.copy')}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="hi0-guide-prompt-row__text">{prompt}</p>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              <div className="hi0-guide-head">
                <div className="hi0-guide-head__title-row">
                  <span
                    className="hi0-guide-head__badge"
                    style={{ background: activeCollection.accent }}
                  >
                    <CollectionGlyph icon={activeCollection.icon} />
                  </span>
                  <div>
                    <h2>{activeCollection.title}</h2>
                    <p>{activeCollection.subtitle}</p>
                  </div>
                </div>
              </div>

              {/* Hero Tip Card */}
              <article className="hi0-guide-card">
                <GuideIllustration kind={activeTip.illustration} accent={activeCollection.accent} />

                <div className="hi0-guide-card__body">
                  <h3>{activeTip.title}</h3>
                  <p className="hi0-guide-card__summary">{activeTip.summary}</p>
                  <p className="hi0-guide-card__detail">{activeTip.detail}</p>

                  {activeTip.actionLabel && activeTip.actionId ? (
                    <button
                      type="button"
                      className="hi0-guide-cta"
                      onClick={() => onAction(activeTip.actionId!)}
                    >
                      {activeTip.actionId === 'restart-desktop-tour' ? (
                        <RotateCcw size={13} aria-hidden="true" />
                      ) : null}
                      <span>{activeTip.actionLabel}</span>
                      {activeTip.actionId !== 'restart-desktop-tour' ? (
                        <ArrowRight size={13} aria-hidden="true" />
                      ) : null}
                    </button>
                  ) : null}
                </div>

                {activeCollection.tips.length > 1 ? (
                  <div className="hi0-guide-card__foot">
                    <button
                      type="button"
                      className="hi0-guide-step-btn"
                      disabled={safeIndex === 0}
                      onClick={() => setTipIndex((i) => Math.max(0, i - 1))}
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                      <span>{t('guide.prevTip')}</span>
                    </button>

                    <div className="hi0-guide-dots" role="tablist" aria-label={t('guide.progressAria')}>
                      {activeCollection.tips.map((tip, idx) => (
                        <button
                          key={tip.id}
                          type="button"
                          role="tab"
                          aria-selected={idx === safeIndex}
                          aria-label={tip.title}
                          className="hi0-guide-dot-btn"
                          data-active={idx === safeIndex}
                          onClick={() => setTipIndex(idx)}
                        />
                      ))}
                    </div>

                    <button
                      type="button"
                      className="hi0-guide-step-btn"
                      disabled={safeIndex >= activeCollection.tips.length - 1}
                      onClick={() =>
                        setTipIndex((i) => Math.min(activeCollection.tips.length - 1, i + 1))
                      }
                    >
                      <span>{t('guide.nextTip')}</span>
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </article>

              {/* Quick Jump List in Current Collection */}
              {activeCollection.tips.length > 1 ? (
                <div className="hi0-guide-toc">
                  {activeCollection.tips.map((tip, idx) => (
                    <button
                      key={tip.id}
                      type="button"
                      className="hi0-guide-toc__item"
                      data-active={idx === safeIndex}
                      onClick={() => setTipIndex(idx)}
                    >
                      <span className="hi0-guide-toc__num">{idx + 1}</span>
                      <span className="hi0-guide-toc__title">{tip.title}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </MacScrollArea>
    </div>
  );
}
