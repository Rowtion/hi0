import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CredentialSubstitutionProxy } from '../credential-proxy.js';

export interface CredentialProxyRouteDeps {
  demoMode: boolean;
  proxy: CredentialSubstitutionProxy | null;
  readJsonBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
  sendDemoModeLocked: (res: ServerResponse) => void;
}

export function createCredentialProxyRouteHandler(deps: CredentialProxyRouteDeps) {
  async function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<boolean> {
    if (req.method === 'GET' && url.pathname === '/api/credentials/bindings') {
      if (deps.demoMode || !deps.proxy) {
        deps.sendJson(res, 200, {
          ok: true,
          demoMode: deps.demoMode || undefined,
          proxy: { running: false, port: null, url: null, bindingCount: 0, auditCount: 0 },
          bindings: [],
        });
        return true;
      }
      deps.sendJson(res, 200, {
        ok: true,
        proxy: deps.proxy.getStatus(),
        bindings: deps.proxy.registry.listPublic(),
      });
      return true;
    }

    if (req.method === 'POST' && url.pathname === '/api/credentials/bindings') {
      if (deps.demoMode) {
        deps.sendDemoModeLocked(res);
        return true;
      }
      if (!deps.proxy) {
        deps.sendJson(res, 501, { ok: false, error: 'Credential substitution proxy unavailable' });
        return true;
      }
      const body = (await deps.readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const result = deps.proxy.registry.register({
        id: typeof body.id === 'string' ? body.id : '',
        envVar: typeof body.envVar === 'string' ? body.envVar : '',
        realValue: typeof body.realValue === 'string' ? body.realValue : '',
        allowedHosts: Array.isArray(body.allowedHosts)
          ? body.allowedHosts.filter((h): h is string => typeof h === 'string')
          : [],
        methods: Array.isArray(body.methods)
          ? body.methods.filter((m): m is string => typeof m === 'string')
          : undefined,
        setHeader: typeof body.setHeader === 'string' ? body.setHeader : undefined,
      });
      if (!result.ok) {
        deps.sendJson(res, 400, result);
        return true;
      }
      deps.sendJson(res, 200, {
        ok: true,
        binding: result.binding,
        proxy: deps.proxy.getStatus(),
      });
      return true;
    }

    const delMatch =
      req.method === 'DELETE' ? url.pathname.match(/^\/api\/credentials\/bindings\/([^/]+)$/) : null;
    if (delMatch) {
      if (deps.demoMode) {
        deps.sendDemoModeLocked(res);
        return true;
      }
      if (!deps.proxy) {
        deps.sendJson(res, 501, { ok: false, error: 'Credential substitution proxy unavailable' });
        return true;
      }
      const id = decodeURIComponent(delMatch[1]!);
      const removed = deps.proxy.registry.remove(id);
      deps.sendJson(res, removed ? 200 : 404, { ok: removed, id });
      return true;
    }

    if (req.method === 'GET' && url.pathname === '/api/credentials/audit') {
      if (deps.demoMode || !deps.proxy) {
        deps.sendJson(res, 200, { ok: true, events: [] });
        return true;
      }
      const rawLimit = Number(url.searchParams.get('limit'));
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : undefined;
      deps.sendJson(res, 200, { ok: true, events: deps.proxy.getAuditEvents(limit) });
      return true;
    }

    return false;
  }

  return { handleRequest };
}
