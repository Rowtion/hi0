import {
  SUPPORTED_LOCALES,
  normalizeLocale,
  t,
  type LocaleId,
  type LocaleOption,
} from '../i18n';

export type OnboardingLanguage = LocaleId;
export type LanguageOption = LocaleOption;
export const ONBOARDING_LANGUAGES: readonly LanguageOption[] = SUPPORTED_LOCALES;
export const normalizeOnboardingLanguage = normalizeLocale;

export type OnboardingSceneId = 'office' | 'dev' | 'research' | 'creative3d';

export interface OnboardingCopy {
  railLabel: string;
  stepNames: readonly [string, string, string, string, string, string, string];
  common: {
    start: string;
    continue: string;
    back: string;
    skipLater: string;
    remove: string;
    testing: string;
    testConnection: string;
    enterOs: string;
  };
  welcome: {
    heading: string;
  };
  language: {
    heading: string;
    lead: string;
  };
  workspace: {
    heading: string;
    lead: string;
    inputLabel: string;
    pickFolder: string;
    picking: string;
    initializing: string;
    readyHint: string;
    emptyError: string;
    pickError: string;
    initError: string;
    connectError: string;
    notEmptyError: string;
    forbiddenError: string;
  };
  network: {
    heading: string;
    lead: string;
    modeAria: string;
    standardTitle: string;
    standardDesc: string;
    offlineTitle: string;
    offlineDesc: string;
    proxyTitle: string;
    proxyDesc: string;
    mirrorTitle: string;
    mirrorDesc: string;
    recommended: string;
    offlineNote: string;
  };
  scenes: {
    heading: string;
    leadStandard: string;
    leadOffline: string;
    gridAria: string;
    skipNow: string;
    items: Record<
      OnboardingSceneId,
      {
        title: string;
        tools: string;
        badge?: string;
      }
    >;
  };
  agents: {
    heading: string;
    leadFound: string;
    leadEmpty: string;
    customLabel: string;
    customPlaceholder: string;
    customDefaultName: string;
    stepWrite: string;
    stepWriting: string;
    stepWritten: string;
    stepOpen: (name: string) => string;
    stepOpening: string;
    stepWaiting: (name: string) => string;
    stepLive: string;
    liveLabel: (name: string) => string;
    liveLatency: (ms: string) => string;
    configReadyLatency: (ms: string) => string;
    copyPrompt: string;
    copiedPrompt: string;
    testPrompt: string;
    writeHint: string;
    customStep1: string;
    customStep2: string;
    customStep3: string;
    customReady: string;
    customConnected: string;
    customHint: string;
    testingConn: string;
    createUserError: string;
    installError: string;
    removeError: string;
    testError: string;
    serviceError: string;
    mcpServiceError: string;
    removeUserError: string;
  };
  appearance: {
    heading: string;
    ariaLabel: string;
    light: string;
    dark: string;
    system: string;
  };
  ready: {
    heading: string;
    lead: string;
  };
  download: {
    heading: string;
    runtimeTitle: string;
    runtimeReady: string;
    packsTitle: string;
    packsNone: string;
    packWaiting: string;
    packInstalling: string;
    packDone: string;
    packFailed: string;
    packRetry: string;
    offlineSkipped: string;
  };
  bootstrap: {
    needContainerCli: string;
    downloading: string;
    verifying: string;
    importing: string;
    startingEngine: string;
    startingVm: string;
    interrupted: string;
    checking: string;
    etaSec: (seconds: number) => string;
    downloadContainerBtn: string;
    checkAgainBtn: string;
    retryBtn: string;
    preparingBtn: (percent: number) => string;
    enterAnyway: string;
    bgDownloading: (percent: number) => string;
    bgNeedContainer: string;
    bgPaused: string;
    bgPreparing: string;
    errorByCode: (code: string | null | undefined) => string;
  };
}

export function getOnboardingCopy(lang: OnboardingLanguage): OnboardingCopy {
  const tr = (key: Parameters<typeof t>[0], vars?: Parameters<typeof t>[1]) => t(key, vars, lang);
  return {
    railLabel: tr('onboarding.railLabel'),
    stepNames: [
      tr('onboarding.step.welcome'),
      tr('onboarding.step.language'),
      tr('onboarding.step.workspace'),
      tr('onboarding.step.network'),
      tr('onboarding.step.agents'),
      tr('onboarding.step.download'),
      tr('onboarding.step.ready'),
    ],
    common: {
      start: tr('onboarding.common.start'),
      continue: tr('onboarding.common.continue'),
      back: tr('onboarding.common.back'),
      skipLater: tr('onboarding.common.skipLater'),
      remove: tr('onboarding.common.remove'),
      testing: tr('onboarding.common.testing'),
      testConnection: tr('onboarding.common.testConnection'),
      enterOs: tr('onboarding.common.enterOs'),
    },
    welcome: {
      heading: tr('onboarding.welcome.heading'),
    },
    language: {
      heading: tr('onboarding.language.heading'),
      lead: tr('onboarding.language.lead'),
    },
    workspace: {
      heading: tr('onboarding.workspace.heading'),
      lead: tr('onboarding.workspace.lead'),
      inputLabel: tr('onboarding.workspace.inputLabel'),
      pickFolder: tr('onboarding.workspace.pickFolder'),
      picking: tr('onboarding.workspace.picking'),
      initializing: tr('onboarding.workspace.initializing'),
      readyHint: tr('onboarding.workspace.readyHint'),
      emptyError: tr('onboarding.workspace.emptyError'),
      pickError: tr('onboarding.workspace.pickError'),
      initError: tr('onboarding.workspace.initError'),
      connectError: tr('onboarding.workspace.connectError'),
      notEmptyError: tr('onboarding.workspace.notEmptyError'),
      forbiddenError: tr('onboarding.workspace.forbiddenError'),
    },
    network: {
      heading: tr('onboarding.network.heading'),
      lead: tr('onboarding.network.lead'),
      modeAria: tr('onboarding.network.modeAria'),
      standardTitle: tr('onboarding.network.standardTitle'),
      standardDesc: tr('onboarding.network.standardDesc'),
      offlineTitle: tr('onboarding.network.offlineTitle'),
      offlineDesc: tr('onboarding.network.offlineDesc'),
      proxyTitle: tr('onboarding.network.proxyTitle'),
      proxyDesc: tr('onboarding.network.proxyDesc'),
      mirrorTitle: tr('onboarding.network.mirrorTitle'),
      mirrorDesc: tr('onboarding.network.mirrorDesc'),
      recommended: tr('onboarding.network.recommended'),
      offlineNote: tr('onboarding.network.offlineNote'),
    },
    scenes: {
      heading: tr('onboarding.scenes.heading'),
      leadStandard: tr('onboarding.scenes.leadStandard'),
      leadOffline: tr('onboarding.scenes.leadOffline'),
      gridAria: tr('onboarding.scenes.gridAria'),
      skipNow: tr('onboarding.scenes.skipNow'),
      items: {
        office: {
          title: tr('onboarding.scenes.office.title'),
          tools: tr('onboarding.scenes.office.tools'),
        },
        dev: {
          title: tr('onboarding.scenes.dev.title'),
          tools: tr('onboarding.scenes.dev.tools'),
        },
        research: {
          title: tr('onboarding.scenes.research.title'),
          tools: tr('onboarding.scenes.research.tools'),
        },
        creative3d: {
          title: tr('onboarding.scenes.creative3d.title'),
          tools: tr('onboarding.scenes.creative3d.tools'),
          badge: tr('onboarding.scenes.creative3d.badge'),
        },
      },
    },
    agents: {
      heading: tr('onboarding.agents.heading'),
      leadFound: tr('onboarding.agents.leadFound'),
      leadEmpty: tr('onboarding.agents.leadEmpty'),
      customLabel: tr('onboarding.agents.customLabel'),
      customPlaceholder: tr('onboarding.agents.customPlaceholder'),
      customDefaultName: tr('onboarding.agents.customDefaultName'),
      stepWrite: tr('onboarding.agents.stepWrite'),
      stepWriting: tr('onboarding.agents.stepWriting'),
      stepWritten: tr('onboarding.agents.stepWritten'),
      stepOpen: (name) => tr('onboarding.agents.stepOpen', { name }),
      stepOpening: tr('onboarding.agents.stepOpening'),
      stepWaiting: (name) => tr('onboarding.agents.stepWaiting', { name }),
      stepLive: tr('onboarding.agents.stepLive'),
      liveLabel: (name) => tr('onboarding.agents.liveLabel', { name }),
      liveLatency: (ms) => tr('onboarding.agents.liveLatency', { suffix: ms ? ` · ${ms}` : '' }),
      configReadyLatency: (ms) =>
        tr('onboarding.agents.configReadyLatency', { suffix: ms ? ` · Hub ${ms}` : '' }),
      copyPrompt: tr('onboarding.agents.copyPrompt'),
      copiedPrompt: tr('onboarding.agents.copiedPrompt'),
      testPrompt: tr('onboarding.agents.testPrompt'),
      writeHint: tr('onboarding.agents.writeHint'),
      customStep1: tr('onboarding.agents.customStep1'),
      customStep2: tr('onboarding.agents.customStep2'),
      customStep3: tr('onboarding.agents.customStep3'),
      customReady: tr('onboarding.agents.customReady'),
      customConnected: tr('onboarding.agents.customConnected'),
      customHint: tr('onboarding.agents.customHint'),
      testingConn: tr('onboarding.agents.testingConn'),
      createUserError: tr('onboarding.agents.createUserError'),
      installError: tr('onboarding.agents.installError'),
      removeError: tr('onboarding.agents.removeError'),
      testError: tr('onboarding.agents.testError'),
      serviceError: tr('onboarding.agents.serviceError'),
      mcpServiceError: tr('onboarding.agents.mcpServiceError'),
      removeUserError: tr('onboarding.agents.removeUserError'),
    },
    appearance: {
      heading: tr('onboarding.appearance.heading'),
      ariaLabel: tr('onboarding.appearance.ariaLabel'),
      light: tr('onboarding.appearance.light'),
      dark: tr('onboarding.appearance.dark'),
      system: tr('onboarding.appearance.system'),
    },
    ready: {
      heading: tr('onboarding.ready.heading'),
      lead: tr('onboarding.ready.lead'),
    },
    download: {
      heading: tr('onboarding.download.heading'),
      runtimeTitle: tr('onboarding.download.runtimeTitle'),
      runtimeReady: tr('onboarding.download.runtimeReady'),
      packsTitle: tr('onboarding.download.packsTitle'),
      packsNone: tr('onboarding.download.packsNone'),
      packWaiting: tr('onboarding.download.packWaiting'),
      packInstalling: tr('onboarding.download.packInstalling'),
      packDone: tr('onboarding.download.packDone'),
      packFailed: tr('onboarding.download.packFailed'),
      packRetry: tr('onboarding.download.packRetry'),
      offlineSkipped: tr('onboarding.download.offlineSkipped'),
    },
    bootstrap: {
      needContainerCli: tr('onboarding.bootstrap.needContainerCli'),
      downloading: tr('onboarding.bootstrap.downloading'),
      verifying: tr('onboarding.bootstrap.verifying'),
      importing: tr('onboarding.bootstrap.importing'),
      startingEngine: tr('onboarding.bootstrap.startingEngine'),
      startingVm: tr('onboarding.bootstrap.startingVm'),
      interrupted: tr('onboarding.bootstrap.interrupted'),
      checking: tr('onboarding.bootstrap.checking'),
      etaSec: (seconds) => tr('onboarding.bootstrap.etaSec', { seconds }),
      downloadContainerBtn: tr('onboarding.bootstrap.downloadContainerBtn'),
      checkAgainBtn: tr('onboarding.bootstrap.checkAgainBtn'),
      retryBtn: tr('onboarding.bootstrap.retryBtn'),
      preparingBtn: (percent) => tr('onboarding.bootstrap.preparingBtn', { percent }),
      enterAnyway: tr('onboarding.bootstrap.enterAnyway'),
      bgDownloading: (percent) => tr('onboarding.bootstrap.bgDownloading', { percent }),
      bgNeedContainer: tr('onboarding.bootstrap.bgNeedContainer'),
      bgPaused: tr('onboarding.bootstrap.bgPaused'),
      bgPreparing: tr('onboarding.bootstrap.bgPreparing'),
      errorByCode: (code) => {
        switch (code) {
          case 'CONTAINER_CLI_MISSING':
            return tr('onboarding.bootstrap.errContainerCliMissing');
          case 'ENGINE_START_FAILED':
            return tr('onboarding.bootstrap.errEngineStartFailed');
          case 'MANIFEST_FETCH_FAILED':
            return tr('onboarding.bootstrap.errManifestFetchFailed');
          case 'DOWNLOAD_FAILED':
            return tr('onboarding.bootstrap.errDownloadFailed');
          case 'CHECKSUM_MISMATCH':
            return tr('onboarding.bootstrap.errChecksumMismatch');
          case 'IMPORT_FAILED':
            return tr('onboarding.bootstrap.errImportFailed');
          case 'VM_START_FAILED':
            return tr('onboarding.bootstrap.errVmStartFailed');
          default:
            return tr('onboarding.bootstrap.errGeneric');
        }
      },
    },
  };
}
