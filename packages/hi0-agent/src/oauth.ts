import { randomUUID } from 'node:crypto';
import {
  finishSignIn as finishChatgptSignIn,
  startSignIn as startChatgptSignIn,
  type ChatgptSignIn,
} from 'libfx/chatgpt';
import {
  finishSignIn as finishGrokSignIn,
  pollDeviceSignIn as pollGrokDeviceSignIn,
  startDeviceSignIn as startGrokDeviceSignIn,
  startSignIn as startGrokSignIn,
  type GrokDeviceSignIn,
  type GrokSignIn,
} from 'libfx/grok';
import type { AgentSpaceStore } from './store.js';

export type OAuthProviderId = 'codex' | 'grok';

export type PendingOAuthFlow =
  | {
      flowId: string;
      providerId: 'codex';
      mode: 'pkce';
      url: string;
      signIn: ChatgptSignIn;
      createdAt: number;
    }
  | {
      flowId: string;
      providerId: 'grok';
      mode: 'pkce';
      url: string;
      signIn: GrokSignIn;
      createdAt: number;
    }
  | {
      flowId: string;
      providerId: 'grok';
      mode: 'device';
      verificationUrl: string;
      userCode: string;
      intervalMs: number;
      expiresAt: number;
      device: GrokDeviceSignIn;
      createdAt: number;
    };

export type StartOAuthResponse =
  | {
      ok: true;
      flowId: string;
      providerId: OAuthProviderId;
      mode: 'pkce';
      url: string;
    }
  | {
      ok: true;
      flowId: string;
      providerId: 'grok';
      mode: 'device';
      verificationUrl: string;
      userCode: string;
      intervalMs: number;
      expiresAt: number;
    };

export class ProviderOAuthManager {
  private readonly store: AgentSpaceStore;
  private readonly flows = new Map<string, PendingOAuthFlow>();

  constructor(store: AgentSpaceStore) {
    this.store = store;
  }

  private pruneExpired(): void {
    const cutoff = Date.now() - 15 * 60_000;
    for (const [id, flow] of this.flows.entries()) {
      if (flow.createdAt < cutoff) {
        this.flows.delete(id);
      }
    }
  }

  async start(providerId: OAuthProviderId): Promise<StartOAuthResponse> {
    this.pruneExpired();
    const flowId = `oauth_${randomUUID()}`;

    if (providerId === 'codex') {
      const signIn = await startChatgptSignIn();
      this.flows.set(flowId, {
        flowId,
        providerId: 'codex',
        mode: 'pkce',
        url: signIn.url,
        signIn,
        createdAt: Date.now(),
      });
      return {
        ok: true,
        flowId,
        providerId: 'codex',
        mode: 'pkce',
        url: signIn.url,
      };
    }

    try {
      const device = await startGrokDeviceSignIn();
      this.flows.set(flowId, {
        flowId,
        providerId: 'grok',
        mode: 'device',
        verificationUrl: device.verificationUrl,
        userCode: device.userCode,
        intervalMs: device.intervalMs,
        expiresAt: device.expiresAt,
        device,
        createdAt: Date.now(),
      });
      return {
        ok: true,
        flowId,
        providerId: 'grok',
        mode: 'device',
        verificationUrl: device.verificationUrl,
        userCode: device.userCode,
        intervalMs: device.intervalMs,
        expiresAt: device.expiresAt,
      };
    } catch {
      const signIn = await startGrokSignIn();
      this.flows.set(flowId, {
        flowId,
        providerId: 'grok',
        mode: 'pkce',
        url: signIn.url,
        signIn,
        createdAt: Date.now(),
      });
      return {
        ok: true,
        flowId,
        providerId: 'grok',
        mode: 'pkce',
        url: signIn.url,
      };
    }
  }

  async finish(
    flowId: string,
    callbackAddress: string,
  ): Promise<{ ok: true; providerId: OAuthProviderId; accountId: string | null }> {
    const flow = this.flows.get(flowId);
    if (!flow || flow.mode !== 'pkce') {
      throw new Error('登录会话已失效，请重新打开登录页');
    }

    const creds =
      flow.providerId === 'codex'
        ? await finishChatgptSignIn(flow.signIn, callbackAddress)
        : await finishGrokSignIn(flow.signIn, callbackAddress);

    this.store.updateProvider(
      flow.providerId,
      { oauth: creds },
      { setActive: true },
    );
    this.flows.delete(flowId);
    return {
      ok: true,
      providerId: flow.providerId,
      accountId: creds.accountId ?? null,
    };
  }

  async poll(
    flowId: string,
  ): Promise<{
    ok: true;
    status: 'pending' | 'authorized';
    providerId: 'grok';
    accountId: string | null;
  }> {
    const flow = this.flows.get(flowId);
    if (!flow || flow.mode !== 'device') {
      throw new Error('设备授权会话已失效，请重新开始');
    }

    const creds = await pollGrokDeviceSignIn(flow.device);
    if (!creds) {
      return {
        ok: true,
        status: 'pending',
        providerId: 'grok',
        accountId: null,
      };
    }

    this.store.updateProvider('grok', { oauth: creds }, { setActive: true });
    this.flows.delete(flowId);
    return {
      ok: true,
      status: 'authorized',
      providerId: 'grok',
      accountId: creds.accountId ?? null,
    };
  }

  disconnect(providerId: OAuthProviderId): void {
    this.store.updateProvider(providerId, { clearOAuth: true });
  }
}
