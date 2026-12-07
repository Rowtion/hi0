import type { MessageKey } from '../i18n';
import type { BuiltinClientId } from './ai-agents';

export type StarterScenarioId =
  | 'calc-modeling'
  | 'inkscape-diagram'
  | 'web-research'
  | 'vscode-ide-loop'
  | 'starry-night'
  | 'photo-retouch'
  | 'financial-report'
  | 'starry-gallery';

export type StarterScenarioIcon =
  | 'palette'
  | 'film'
  | 'rocket'
  | 'box'
  | 'image'
  | 'chart'
  | 'globe'
  | 'code';

export interface StarterScenarioDef {
  id: StarterScenarioId;
  icon: StarterScenarioIcon;
  accent: string;
  tagKey: MessageKey;
  titleKey: MessageKey;
  descKey: MessageKey;
  promptKey: MessageKey;
}

/**
 * Single source of truth for the 4 flagship starter prompts shared by
 * L1 (Dynamic Island starter card) and L3 (Hi0 Tips app).
 */
export const STARTER_SCENARIOS: readonly StarterScenarioDef[] = [
  {
    id: 'calc-modeling',
    icon: 'chart',
    accent: '#1fa854',
    tagKey: 'tour.scenario.calcModeling.tag',
    titleKey: 'tour.scenario.calcModeling.title',
    descKey: 'tour.scenario.calcModeling.desc',
    promptKey: 'tour.scenario.calcModeling.prompt',
  },
  {
    id: 'inkscape-diagram',
    icon: 'palette',
    accent: '#2885f0',
    tagKey: 'tour.scenario.inkscapeDiagram.tag',
    titleKey: 'tour.scenario.inkscapeDiagram.title',
    descKey: 'tour.scenario.inkscapeDiagram.desc',
    promptKey: 'tour.scenario.inkscapeDiagram.prompt',
  },
  {
    id: 'web-research',
    icon: 'globe',
    accent: '#e07a52',
    tagKey: 'tour.scenario.webResearch.tag',
    titleKey: 'tour.scenario.webResearch.title',
    descKey: 'tour.scenario.webResearch.desc',
    promptKey: 'tour.scenario.webResearch.prompt',
  },
  {
    id: 'vscode-ide-loop',
    icon: 'code',
    accent: '#7c5cff',
    tagKey: 'tour.scenario.vscodeIdeLoop.tag',
    titleKey: 'tour.scenario.vscodeIdeLoop.title',
    descKey: 'tour.scenario.vscodeIdeLoop.desc',
    promptKey: 'tour.scenario.vscodeIdeLoop.prompt',
  },
] as const;

export const EXTRA_GUIDE_PROMPTS: readonly StarterScenarioDef[] = [
  {
    id: 'starry-night',
    icon: 'palette',
    accent: '#2563eb',
    tagKey: 'tour.scenario.starryNight.tag',
    titleKey: 'tour.scenario.starryNight.title',
    descKey: 'tour.scenario.starryNight.desc',
    promptKey: 'tour.scenario.starryNight.prompt',
  },
  {
    id: 'photo-retouch',
    icon: 'image',
    accent: '#0891b2',
    tagKey: 'tour.scenario.photoRetouch.tag',
    titleKey: 'tour.scenario.photoRetouch.title',
    descKey: 'tour.scenario.photoRetouch.desc',
    promptKey: 'tour.scenario.photoRetouch.prompt',
  },
  {
    id: 'financial-report',
    icon: 'chart',
    accent: '#16a34a',
    tagKey: 'tour.scenario.financialReport.tag',
    titleKey: 'tour.scenario.financialReport.title',
    descKey: 'tour.scenario.financialReport.desc',
    promptKey: 'tour.scenario.financialReport.prompt',
  },
  {
    id: 'starry-gallery',
    icon: 'globe',
    accent: '#6366f1',
    tagKey: 'tour.scenario.starryGallery.tag',
    titleKey: 'tour.scenario.starryGallery.title',
    descKey: 'tour.scenario.starryGallery.desc',
    promptKey: 'tour.scenario.starryGallery.prompt',
  },
] as const;

/** Full built-in prompt collection displayed in Hi0 Tips -> Featured Prompts. */
export const GUIDE_PROMPTS: readonly StarterScenarioDef[] = [
  ...STARTER_SCENARIOS,
  ...EXTRA_GUIDE_PROMPTS,
] as const;

export type StarterCardStatus = 'open' | 'collapsed' | 'done' | 'dismissed';

export type TourCueId = 'island' | 'stage' | 'stream' | 'outputs' | 'outro';

export const ORDERED_EXPERIENCE_CUES: readonly TourCueId[] = [
  'island',
  'stage',
  'stream',
  'outputs',
] as const;

export interface FirstRunTourState {
  version: 1;
  starterStatus: StarterCardStatus;
  seenCues: Record<TourCueId, boolean>;
  tourDismissed: boolean;
  hadFirstAgentRun: boolean;
  baselineOutputCount: number;
  /** Latest activity entry actionId when this tour session started/restarted */
  baselineEntryId: string | null;
}

export interface TourRuntimeSignals {
  desktopReady: boolean;
  hasModalOpen: boolean;
  agentStageMode: boolean;
  agentStageWindowCount: number;
  hasBottomNarration: boolean;
  hasNewAgentEntry: boolean;
  outputsCount: number;
  dockVisible: boolean;
}

export const FIRST_RUN_TOUR_STORAGE_KEY = 'hi0.firstRunTour.v1';

export function createInitialFirstRunTourState(
  baselineOutputCount = 0,
  baselineEntryId: string | null = null,
): FirstRunTourState {
  return {
    version: 1,
    starterStatus: 'open',
    seenCues: {
      island: false,
      stage: false,
      stream: false,
      outputs: false,
      outro: false,
    },
    tourDismissed: false,
    hadFirstAgentRun: false,
    baselineOutputCount: Math.max(0, baselineOutputCount),
    baselineEntryId,
  };
}

export function loadFirstRunTourState(): FirstRunTourState {
  try {
    const raw = window.localStorage.getItem(FIRST_RUN_TOUR_STORAGE_KEY);
    if (!raw) return createInitialFirstRunTourState(0);
    const parsed = JSON.parse(raw) as Partial<FirstRunTourState> | null;
    if (!parsed || parsed.version !== 1) return createInitialFirstRunTourState(0);
    const starterStatus: StarterCardStatus =
      parsed.starterStatus === 'open' ||
      parsed.starterStatus === 'collapsed' ||
      parsed.starterStatus === 'done' ||
      parsed.starterStatus === 'dismissed'
        ? parsed.starterStatus
        : 'open';
    const seen = parsed.seenCues ?? ({} as Partial<Record<TourCueId, boolean>>);
    return {
      version: 1,
      starterStatus,
      seenCues: {
        island: Boolean(seen.island),
        stage: Boolean(seen.stage),
        stream: Boolean(seen.stream),
        outputs: Boolean(seen.outputs),
        outro: Boolean(seen.outro),
      },
      tourDismissed: Boolean(parsed.tourDismissed),
      hadFirstAgentRun: Boolean(parsed.hadFirstAgentRun),
      baselineOutputCount:
        typeof parsed.baselineOutputCount === 'number' && Number.isFinite(parsed.baselineOutputCount)
          ? Math.max(0, parsed.baselineOutputCount)
          : 0,
      baselineEntryId:
        typeof parsed.baselineEntryId === 'string' && parsed.baselineEntryId.length > 0
          ? parsed.baselineEntryId
          : null,
    };
  } catch {
    return createInitialFirstRunTourState(0);
  }
}

export function saveFirstRunTourState(state: FirstRunTourState): void {
  try {
    window.localStorage.setItem(FIRST_RUN_TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

/**
 * Resolves the single active L2 contextual micro-cue for the current moment,
 * strictly driven by real runtime events (never pointing at absent UI).
 */
export function resolveActiveTourCue(
  state: FirstRunTourState,
  signals: TourRuntimeSignals,
): TourCueId | null {
  if (!signals.desktopReady || signals.hasModalOpen || state.tourDismissed) {
    return null;
  }

  const { seenCues } = state;

  // During active Agent Stage (horizontal scroll + live narration)
  if (signals.agentStageMode) {
    if (!seenCues.island) return 'island';
    if (signals.agentStageWindowCount >= 1 && !seenCues.stage) return 'stage';
    if (signals.hasBottomNarration && !seenCues.stream) return 'stream';
    return null;
  }

  // While on desktop (outside Agent Stage)
  if (!seenCues.island && signals.hasNewAgentEntry) {
    return 'island';
  }

  const hasFreshOutputs = signals.outputsCount > state.baselineOutputCount;
  if (signals.dockVisible && !seenCues.outputs && hasFreshOutputs) {
    return 'outputs';
  }

  if (state.hadFirstAgentRun && !seenCues.outro && seenCues.island) {
    return 'outro';
  }

  return null;
}

export function markTourCueSeen(state: FirstRunTourState, cue: TourCueId): FirstRunTourState {
  if (state.seenCues[cue]) return state;
  return {
    ...state,
    seenCues: {
      ...state.seenCues,
      [cue]: true,
    },
  };
}

export function getTourCueProgress(cue: TourCueId): { current: number; total: number } | null {
  const idx = ORDERED_EXPERIENCE_CUES.indexOf(cue);
  if (idx < 0) return null;
  return { current: idx + 1, total: ORDERED_EXPERIENCE_CUES.length };
}

export interface StarterClientStatusLike {
  id: string;
  userId?: string;
  connected?: boolean;
}

export interface StarterOsUserLike {
  id: string;
  displayName?: string;
  role: string;
  enabled: boolean;
  lastSeenAt?: number | null;
  actionCount?: number;
  color?: string;
}

export interface ActiveStarterClient {
  id: string;
  name: string;
  builtinClientId?: BuiltinClientId;
  color?: string;
}

/**
 * Resolves the AI client shortcuts shown in the L1 Starter card strictly from
 * activated & enabled OS users (`role === 'agent' && enabled`), rather than
 * blindly listing every host IDE MCP config detected on disk.
 */
export function resolveActiveStarterClients(
  clients: readonly StarterClientStatusLike[] | undefined,
  users: readonly StarterOsUserLike[] | undefined,
  resolveBuiltin: (id: string) => { id: BuiltinClientId; name: string } | null,
): ActiveStarterClient[] {
  if (!Array.isArray(users) || users.length === 0) return [];
  const clientById = new Map<string, StarterClientStatusLike>();
  if (Array.isArray(clients)) {
    for (const c of clients) {
      clientById.set(c.id, c);
      if (c.userId) clientById.set(c.userId, c);
    }
  }

  const activeUsers = users
    .filter((u) => u && u.role === 'agent' && u.enabled)
    .slice()
    .sort((a, b) => {
      const aSeen = typeof a.lastSeenAt === 'number' && a.lastSeenAt > 0 ? a.lastSeenAt : 0;
      const bSeen = typeof b.lastSeenAt === 'number' && b.lastSeenAt > 0 ? b.lastSeenAt : 0;
      if (aSeen !== bSeen) return bSeen - aSeen;
      return (b.actionCount ?? 0) - (a.actionCount ?? 0);
    });

  const result: ActiveStarterClient[] = [];
  const seen = new Set<string>();

  for (const user of activeUsers) {
    if (seen.has(user.id)) continue;
    const builtin = resolveBuiltin(user.id);
    if (builtin) {
      const hostClient = clientById.get(user.id) ?? clientById.get(builtin.id);
      const hasHandshake = typeof user.lastSeenAt === 'number' && user.lastSeenAt > 0;
      // Built-in MCP host clients must either have an active host config or a completed handshake
      if (hostClient && !hostClient.connected && !hasHandshake) {
        continue;
      }
      result.push({
        id: user.id,
        name: user.displayName?.trim() || builtin.name,
        builtinClientId: builtin.id,
        color: user.color,
      });
      seen.add(user.id);
      continue;
    }

    result.push({
      id: user.id,
      name: user.displayName?.trim() || user.id,
      color: user.color,
    });
    seen.add(user.id);
  }

  return result;
}
