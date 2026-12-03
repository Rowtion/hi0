export type CapabilityPackId =
  | 'graphics-3d'
  | 'office-fonts'
  | 'jvm-runtime'
  | 'latex-publishing'
  | 'python-science';

export interface CapabilityResourceQuota {
  cpuCores: number;
  memoryGb: number;
}

export interface CapabilityPackItem {
  id: CapabilityPackId;
  title: string;
  subtitle: string;
  category: 'graphics' | 'office' | 'runtime' | 'publishing';
  estimatedSizeMB: number;
  recommendedQuota?: CapabilityResourceQuota;
  requiresRestart: boolean;
  unlocksLabels: string[];
  installed: boolean;
  enabled: boolean;
  verified: boolean;
  inUseBy: string[];
}

export interface CapabilityPresetItem {
  id: string;
  title: string;
  subtitle: string;
  capabilityIds: CapabilityPackId[];
  recommendedQuota: CapabilityResourceQuota;
}

export interface CapabilitiesResponse {
  ok: boolean;
  packs: CapabilityPackItem[];
  presets: CapabilityPresetItem[];
  enabledIds: CapabilityPackId[];
  recommendedQuota: CapabilityResourceQuota | null;
  currentQuota?: CapabilityResourceQuota;
  appliedQuota?: CapabilityResourceQuota;
  restartRequired?: boolean;
  installed?: CapabilityPackId[];
  removed?: string | null;
  inUseBy?: string[];
  code?: string;
  error?: string;
}

export async function fetchCapabilities(
  apiBase = '',
  headers?: HeadersInit,
): Promise<CapabilitiesResponse> {
  const res = await fetch(`${apiBase}/api/capabilities`, { headers });
  const data = (await res.json()) as CapabilitiesResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function installCapabilities(
  payload: {
    id?: CapabilityPackId;
    ids?: CapabilityPackId[];
    presetId?: string;
    presetIds?: string[];
    applyRecommendedQuota?: boolean;
  },
  apiBase = '',
  headers?: HeadersInit,
): Promise<CapabilitiesResponse> {
  const res = await fetch(`${apiBase}/api/capabilities/install`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as CapabilitiesResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function uninstallCapability(
  id: CapabilityPackId,
  options?: { force?: boolean; apiBase?: string; headers?: HeadersInit },
): Promise<CapabilitiesResponse> {
  const apiBase = options?.apiBase ?? '';
  const res = await fetch(`${apiBase}/api/capabilities/uninstall`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    body: JSON.stringify({ id, ...(options?.force ? { force: true } : {}) }),
  });
  const data = (await res.json()) as CapabilitiesResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}
