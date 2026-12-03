import assert from 'node:assert/strict';
import test from 'node:test';
import { setLocale, t } from '../src/i18n';
import {
  STARTER_SCENARIOS,
  createInitialFirstRunTourState,
  getTourCueProgress,
  markTourCueSeen,
  resolveActiveTourCue,
  type TourRuntimeSignals,
} from '../src/onboarding/first-run-tour';

const BASE_SIGNALS: TourRuntimeSignals = {
  desktopReady: true,
  hasModalOpen: false,
  agentStageMode: false,
  agentStageWindowCount: 0,
  hasBottomNarration: false,
  hasNewAgentEntry: false,
  outputsCount: 0,
  dockVisible: true,
};

test('STARTER_SCENARIOS exposes the 4 flagship prompts cleanly across locales', async () => {
  assert.deepEqual(
    STARTER_SCENARIOS.map((s) => s.id),
    ['draw-guess', 'science-video', 'deploy-2048', 'blender-spaceship'],
  );

  await setLocale('zh-Hans', { persist: false });
  assert.match(t('tour.scenario.drawGuess.prompt'), /你先画/);
  assert.match(t('tour.scenario.scienceVideo.prompt'), /60 秒.*为什么睡觉会做梦/);
  assert.match(t('tour.scenario.deploy2048.prompt'), /gabrielecirulli\/2048/);
  assert.match(t('tour.scenario.blenderSpaceship.prompt'), /Three\.js.*爆炸图/);

  await setLocale('en', { persist: false });
  for (const s of STARTER_SCENARIOS) {
    assert.ok(t(s.titleKey).length > 0);
    assert.ok(t(s.promptKey).length > 10);
  }
});

test('L2 contextual tour progresses strictly in response to real Agent Stage and Output events', () => {
  let state = createInitialFirstRunTourState(2);

  // Idle desktop with no runs yet -> no L2 cue (L1 handles this phase)
  assert.equal(resolveActiveTourCue(state, { ...BASE_SIGNALS, outputsCount: 2 }), null);

  // External agent starts working in Agent Stage with 1 window and narration
  const activeStageSignals: TourRuntimeSignals = {
    ...BASE_SIGNALS,
    agentStageMode: true,
    agentStageWindowCount: 1,
    hasBottomNarration: true,
    hasNewAgentEntry: true,
    outputsCount: 2,
    dockVisible: false,
  };
  state = { ...state, starterStatus: 'done', hadFirstAgentRun: true };

  // Step 1: Dynamic Island
  assert.equal(resolveActiveTourCue(state, activeStageSignals), 'island');
  assert.deepEqual(getTourCueProgress('island'), { current: 1, total: 4 });
  state = markTourCueSeen(state, 'island');

  // Step 2: Horizontal Scroll Stage
  assert.equal(resolveActiveTourCue(state, activeStageSignals), 'stage');
  assert.deepEqual(getTourCueProgress('stage'), { current: 2, total: 4 });
  state = markTourCueSeen(state, 'stage');

  // Step 3: Bottom Execution Stream
  assert.equal(resolveActiveTourCue(state, activeStageSignals), 'stream');
  assert.deepEqual(getTourCueProgress('stream'), { current: 3, total: 4 });
  state = markTourCueSeen(state, 'stream');

  // Nothing else during Stage once island + stage + stream are seen
  assert.equal(resolveActiveTourCue(state, activeStageSignals), null);

  // Returns to desktop with a newly produced output (3 > baseline 2) -> Step 4: Outputs
  const postRunWithOutput: TourRuntimeSignals = {
    ...BASE_SIGNALS,
    hasNewAgentEntry: true,
    outputsCount: 3,
    dockVisible: true,
  };
  assert.equal(resolveActiveTourCue(state, postRunWithOutput), 'outputs');
  assert.deepEqual(getTourCueProgress('outputs'), { current: 4, total: 4 });
  state = markTourCueSeen(state, 'outputs');

  // Step 5: Outro pointing to Tips app for replay & more guides
  assert.equal(resolveActiveTourCue(state, postRunWithOutput), 'outro');
  assert.equal(getTourCueProgress('outro'), null);
  state = markTourCueSeen(state, 'outro');

  // Completed tour stays completely silent
  assert.equal(resolveActiveTourCue(state, postRunWithOutput), null);
});

test('L2 never points at empty outputs and hides when modals are open or dismissed', () => {
  let state = createInitialFirstRunTourState(1);
  state = {
    ...state,
    starterStatus: 'done',
    hadFirstAgentRun: true,
    seenCues: { island: true, stage: true, stream: true, outputs: false, outro: false },
  };

  // No new outputs yet -> goes straight to outro instead of pointing at an empty Dock stack
  assert.equal(resolveActiveTourCue(state, { ...BASE_SIGNALS, outputsCount: 1 }), 'outro');

  // Any modal open suppresses contextual cues
  assert.equal(
    resolveActiveTourCue(state, { ...BASE_SIGNALS, outputsCount: 1, hasModalOpen: true }),
    null,
  );

  // Dismissed tour suppresses all cues
  assert.equal(
    resolveActiveTourCue({ ...state, tourDismissed: true }, { ...BASE_SIGNALS, outputsCount: 2 }),
    null,
  );
});

test('replaying the desktop tour baselines existing history so prior activity never blocks L1 or prematurely fires L2', () => {
  const replayed = createInitialFirstRunTourState(5, 'act-old-99');
  assert.equal(replayed.starterStatus, 'open');
  assert.equal(replayed.baselineOutputCount, 5);
  assert.equal(replayed.baselineEntryId, 'act-old-99');

  // With only historical entries (hasNewAgentEntry=false) and historical outputs (5 <= 5), L2 stays quiet
  assert.equal(
    resolveActiveTourCue(replayed, {
      ...BASE_SIGNALS,
      hasNewAgentEntry: false,
      outputsCount: 5,
    }),
    null,
  );

  // Once a fresh external Agent entry arrives (actionId !== baselineEntryId), L2 wakes up at step 1 (island)
  assert.equal(
    resolveActiveTourCue(replayed, {
      ...BASE_SIGNALS,
      hasNewAgentEntry: true,
      outputsCount: 5,
    }),
    'island',
  );
});
