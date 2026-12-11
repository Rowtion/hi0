export type CapabilityPackId =
  | 'graphics-3d'
  | 'office-fonts'
  | 'jvm-runtime'
  | 'latex-publishing'
  | 'python-science';

export type CapabilityCategory = 'graphics' | 'office' | 'runtime' | 'publishing';

export interface CapabilityResourceQuota {
  cpuCores: number;
  memoryGb: number;
}

export interface CapabilityPackDefinition {
  id: CapabilityPackId;
  title: string;
  subtitle: string;
  category: CapabilityCategory;
  estimatedSizeMB: number;
  aptPackages: readonly string[];
  detectFiles?: readonly string[];
  detectPackages?: readonly string[];
  removeDpkgExcludes?: readonly string[];
  guiEnv?: Readonly<Record<string, string>>;
  postInstallHook?: string;
  recommendedQuota?: CapabilityResourceQuota;
  requiresRestart: boolean;
  unlocksLabels: readonly string[];
}

export interface CapabilityPresetDefinition {
  id: string;
  title: string;
  subtitle: string;
  capabilityIds: readonly CapabilityPackId[];
  recommendedQuota: CapabilityResourceQuota;
}

export interface GuestCapabilityState {
  id: string;
  installed: boolean;
  enabled: boolean;
  verified?: boolean;
  inUseBy?: string[];
}

export interface CapabilityPackView extends CapabilityPackDefinition {
  installed: boolean;
  enabled: boolean;
  verified: boolean;
  inUseBy: string[];
}

export const CAPABILITY_PACKS: readonly CapabilityPackDefinition[] = [
  {
    id: 'graphics-3d',
    title: '3D 与专业图形渲染',
    subtitle: '开启软件 3D 视口与专业图形渲染，支持 Blender 等创作软件',
    category: 'graphics',
    estimatedSizeMB: 195,
    aptPackages: ['libgl1-mesa-dri', 'libegl-mesa0', 'libglx-mesa0', 'libz3-4'],
    detectFiles: [
      '/usr/lib/aarch64-linux-gnu/dri/libdril_dri.so',
      '/usr/lib/aarch64-linux-gnu/dri/swrast_dri.so',
      '/usr/lib/aarch64-linux-gnu/dri/kms_swrast_dri.so',
      '/usr/lib/aarch64-linux-gnu/libz3.so.4',
      '/usr/lib/x86_64-linux-gnu/dri/libdril_dri.so',
      '/usr/lib/x86_64-linux-gnu/dri/swrast_dri.so',
      '/usr/lib/x86_64-linux-gnu/dri/kms_swrast_dri.so',
      '/usr/lib/x86_64-linux-gnu/libz3.so.4',
    ],
    removeDpkgExcludes: [
      '/usr/lib/*/libLLVM*.so*',
      '/usr/lib/*/libz3.so*',
      '/usr/lib/*/libgallium-*.so',
      '/usr/lib/*/dri/*',
      '/usr/lib/*/gbm/*',
    ],
    guiEnv: {
      LIBGL_ALWAYS_SOFTWARE: '1',
      GALLIUM_DRIVER: 'llvmpipe',
    },
    recommendedQuota: {
      cpuCores: 6,
      memoryGb: 8,
    },
    requiresRestart: false,
    unlocksLabels: ['Blender', '3D 建模', '专业图形视口'],
  },
  {
    id: 'office-fonts',
    title: '办公排版字体与图标',
    subtitle: '兼容常见文档与演示文稿字体，补齐桌面图标与彩色表情',
    category: 'office',
    estimatedSizeMB: 45,
    aptPackages: [
      'fonts-crosextra-carlito',
      'fonts-crosextra-caladea',
      'fonts-liberation',
      'fonts-noto-color-emoji',
      'breeze-icon-theme',
    ],
    detectPackages: ['fonts-crosextra-carlito', 'fonts-liberation', 'breeze-icon-theme'],
    postInstallHook: 'refresh-fonts-and-icons',
    requiresRestart: false,
    unlocksLabels: ['Word / PPT 版式兼容', 'PDF 图标补齐', '彩色 Emoji'],
  },
  {
    id: 'jvm-runtime',
    title: 'Java 运行环境',
    subtitle: '支持数据库管理、科研可视化等专业桌面软件',
    category: 'runtime',
    estimatedSizeMB: 240,
    aptPackages: ['default-jre'],
    detectPackages: ['default-jre'],
    requiresRestart: false,
    unlocksLabels: ['DBeaver', '科研 Java 工具'],
  },
  {
    id: 'latex-publishing',
    title: '学术排版与论文导出',
    subtitle: '支持中文论文排版、公式编译与高质量 PDF 导出',
    category: 'publishing',
    estimatedSizeMB: 520,
    aptPackages: [
      'texlive-xetex',
      'texlive-lang-chinese',
      'texlive-latex-recommended',
      'pandoc',
    ],
    detectPackages: ['texlive-xetex', 'texlive-lang-chinese', 'pandoc'],
    requiresRestart: false,
    unlocksLabels: ['中文 XeLaTeX', '学术 PDF 编译', '文档格式转换'],
  },
  {
    id: 'python-science',
    title: '数据科学计算包',
    subtitle: '预装数值计算、统计绘图与机器学习常用组件',
    category: 'runtime',
    estimatedSizeMB: 280,
    aptPackages: [
      'python3-numpy',
      'python3-pandas',
      'python3-scipy',
      'python3-matplotlib',
      'python3-pil',
      'python3-openpyxl',
      'python3-sklearn',
      'python3-seaborn',
    ],
    detectPackages: ['python3-numpy', 'python3-pandas', 'python3-scipy'],
    requiresRestart: false,
    unlocksLabels: ['数据分析', '科学绘图', '机器学习'],
  },
];

export const CAPABILITY_PRESETS: readonly CapabilityPresetDefinition[] = [
  {
    id: 'standard',
    title: '轻量办公与协作',
    subtitle: '快速启动，覆盖文档、网页协作与日常工具',
    capabilityIds: ['office-fonts'],
    recommendedQuota: { cpuCores: 4, memoryGb: 4 },
  },
  {
    id: 'dev-data',
    title: '代码与数据分析',
    subtitle: '适合软件开发、数据库管理与数据建模',
    capabilityIds: ['office-fonts', 'python-science'],
    recommendedQuota: { cpuCores: 4, memoryGb: 6 },
  },
  {
    id: 'research',
    title: '科研文献与论文',
    subtitle: '覆盖文献管理、统计绘图与中文论文排版',
    capabilityIds: ['office-fonts', 'python-science', 'latex-publishing'],
    recommendedQuota: { cpuCores: 4, memoryGb: 6 },
  },
  {
    id: 'creative-3d',
    title: '3D 与专业创作',
    subtitle: '开启专业图形渲染与更高算力，支持 3D 与重型创作软件',
    capabilityIds: ['office-fonts', 'graphics-3d'],
    recommendedQuota: { cpuCores: 6, memoryGb: 8 },
  },
];

const PACK_BY_ID = new Map<string, CapabilityPackDefinition>(
  CAPABILITY_PACKS.map((pack) => [pack.id, pack]),
);

const PRESET_BY_ID = new Map<string, CapabilityPresetDefinition>(
  CAPABILITY_PRESETS.map((preset) => [preset.id, preset]),
);

export function isCapabilityPackId(value: string): value is CapabilityPackId {
  return PACK_BY_ID.has(value);
}

export function findCapabilityPack(id: string): CapabilityPackDefinition | undefined {
  return PACK_BY_ID.get(id.trim());
}

export function findCapabilityPreset(id: string): CapabilityPresetDefinition | undefined {
  return PRESET_BY_ID.get(id.trim());
}

/**
 * Expand a mix of explicit capability IDs and/or onboarding preset IDs into a deduplicated,
 * strictly validated list of CapabilityPackIds.
 */
export function resolveCapabilitySelection(input: {
  ids?: string[];
  presetIds?: string[];
}): { ids: CapabilityPackId[]; unknown: string[] } {
  const resolved: CapabilityPackId[] = [];
  const seen = new Set<CapabilityPackId>();
  const unknown: string[] = [];

  const addPack = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (isCapabilityPackId(clean)) {
      if (!seen.has(clean)) {
        seen.add(clean);
        resolved.push(clean);
      }
    } else {
      unknown.push(clean);
    }
  };

  for (const rawPreset of input.presetIds ?? []) {
    const preset = findCapabilityPreset(rawPreset);
    if (!preset) {
      if (rawPreset.trim()) unknown.push(rawPreset.trim());
      continue;
    }
    for (const cid of preset.capabilityIds) {
      addPack(cid);
    }
  }
  for (const rawId of input.ids ?? []) {
    addPack(rawId);
  }
  return { ids: resolved, unknown };
}

/**
 * Compute the highest recommended CPU/memory quota across a set of capability packs and/or presets,
 * clamped to host safety limits.
 */
export function computeRecommendedQuota(
  packIds: readonly CapabilityPackId[],
  presetIds: readonly string[] = [],
  limits?: { maxCpuCores?: number; maxMemoryGb?: number },
): CapabilityResourceQuota | null {
  let cpu = 0;
  let mem = 0;

  for (const pid of presetIds) {
    const preset = findCapabilityPreset(pid);
    if (preset?.recommendedQuota) {
      cpu = Math.max(cpu, preset.recommendedQuota.cpuCores);
      mem = Math.max(mem, preset.recommendedQuota.memoryGb);
    }
  }
  for (const id of packIds) {
    const pack = findCapabilityPack(id);
    if (pack?.recommendedQuota) {
      cpu = Math.max(cpu, pack.recommendedQuota.cpuCores);
      mem = Math.max(mem, pack.recommendedQuota.memoryGb);
    }
  }

  if (cpu === 0 && mem === 0) {
    return null;
  }

  const maxCpu = limits?.maxCpuCores && limits.maxCpuCores > 0 ? limits.maxCpuCores : 64;
  const maxMem = limits?.maxMemoryGb && limits.maxMemoryGb > 0 ? limits.maxMemoryGb : 256;
  return {
    cpuCores: Math.max(1, Math.min(maxCpu, cpu || 4)),
    memoryGb: Math.max(2, Math.min(maxMem, mem || 4)),
  };
}

export function buildCapabilityPackViews(
  guestStates: readonly GuestCapabilityState[] = [],
  inUseByPack?: Readonly<Record<string, string[]>>,
): CapabilityPackView[] {
  const byId = new Map(guestStates.map((s) => [s.id, s]));
  return CAPABILITY_PACKS.map((pack) => {
    const live = byId.get(pack.id);
    const mergedInUse = new Set<string>([
      ...(live?.inUseBy ?? []),
      ...(inUseByPack?.[pack.id] ?? []),
    ]);
    return {
      ...pack,
      installed: Boolean(live?.installed),
      enabled: Boolean(live?.enabled),
      verified: Boolean(live?.verified ?? live?.installed),
      inUseBy: Array.from(mergedInUse),
    };
  });
}
