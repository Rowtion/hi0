import { randomBytes, randomUUID } from 'node:crypto';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import {
  canonicalizeHostname,
  matchesAllowedDomain,
  resolveAndGuardHost,
  sanitizeViolationText,
  type DnsLookupFn,
  type EgressViolationReason,
} from './egress-proxy.js';
import type { NetworkEgressPolicy } from './network-egress.js';

export const CREDENTIAL_SENTINEL_PREFIX = 'hi0_cred_';
const SENTINEL_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789_-';
const VALID_BINDING_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const VALID_ENV_VAR_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
const VALID_HEADER_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ALLOWED_HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'x-hi0-target-host',
  'x-hi0-target-port',
  'x-hi0-target-scheme',
]);

export interface CredentialBindingInput {
  id: string;
  envVar: string;
  realValue: string;
  allowedHosts: string[];
  methods?: string[];
  /** Optional header name set outright on matching host+method (e.g. `authorization`). */
  setHeader?: string;
}

export interface PublicCredentialBinding {
  id: string;
  envVar: string;
  sentinel: string;
  allowedHosts: string[];
  methods: string[];
  setHeader: string | null;
  configured: boolean;
  updatedAt: number;
}

interface StoredCredentialBinding extends PublicCredentialBinding {
  realValue: string;
}

export interface CredentialAuditEvent {
  id: number;
  timestamp: number;
  outcome: 'substituted' | 'blocked_laundering' | 'blocked_ssrf' | 'blocked_invalid';
  targetHost: string;
  method: string;
  bindingIds: string[];
  detail: string;
}

/**
 * Mint an opaque, shell-safe sentinel `hi0_cred_<uuid4>` padded up to the real value's byte length
 * (adapted from anthropics/sandbox-runtime credential-sentinel.ts).
 */
export function mintCredentialSentinel(realValue: string): string {
  const base = `${CREDENTIAL_SENTINEL_PREFIX}${randomUUID()}`;
  const pad = Buffer.byteLength(realValue, 'utf8') - base.length;
  if (pad <= 0) return base;
  let out = base;
  for (const b of randomBytes(pad)) {
    out += SENTINEL_ALPHABET[b % SENTINEL_ALPHABET.length];
  }
  return out;
}

/**
 * Validate a credential `allowedHosts` entry (adapted from smolvm credential-substitution rules):
 * - lowercase DNS name or whole-label wildcard `*.example.com` (never `*.com`, never IP literals, never ports/schemes).
 */
export function sanitizeCredentialAllowedHost(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase().replace(/\.+$/, '');
  if (!trimmed || trimmed.length > 253) return null;
  if (trimmed.includes('://') || trimmed.includes('/') || trimmed.includes(':') || trimmed.includes('@')) {
    return null;
  }
  if (isIP(trimmed) !== 0) return null;
  if (trimmed === 'localhost' || trimmed.endsWith('.localhost') || trimmed.endsWith('.local')) {
    return null;
  }
  if (trimmed.startsWith('*.')) {
    const rest = trimmed.slice(2);
    // Require at least two labels after `*.` (reject `*.com`, `*.org` public-suffix wildcards)
    if (!rest || !rest.includes('.') || rest.includes('*')) return null;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(rest)) {
      return null;
    }
    return `*.${rest}`;
  }
  if (trimmed.includes('*')) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Whole-label wildcard matching: `*.example.com` matches subdomains (`api.example.com`), NOT apex `example.com`
 * (list both explicitly to cover both, matching smolvm's least-privilege contract).
 */
export function matchesCredentialHost(hostname: string, allowedHosts: readonly string[]): boolean {
  const host = canonicalizeHostname(hostname);
  if (!host || isIP(host) !== 0) return false;
  for (const pat of allowedHosts) {
    if (pat.startsWith('*.')) {
      const suffix = pat.slice(1); // `.example.com`
      if (host.endsWith(suffix) && host.length > suffix.length) {
        return true;
      }
    } else if (host === pat) {
      return true;
    }
  }
  return false;
}

/**
 * Per-host in-memory credential sentinel registry.
 * Real values never enter the guest VM, workspace files, checkpoints, or public API responses.
 */
export class CredentialSentinelRegistry {
  private readonly byId = new Map<string, StoredCredentialBinding>();
  private readonly bySentinel = new Map<string, StoredCredentialBinding>();

  register(input: CredentialBindingInput): { ok: true; binding: PublicCredentialBinding } | { ok: false; error: string } {
    const id = input.id.trim().toLowerCase();
    if (!VALID_BINDING_ID_RE.test(id)) {
      return { ok: false, error: 'Invalid binding id (use lowercase alphanumeric, _ or -)' };
    }
    const envVar = input.envVar.trim().toUpperCase();
    if (!VALID_ENV_VAR_RE.test(envVar)) {
      return { ok: false, error: 'Invalid environment variable name' };
    }
    if (typeof input.realValue !== 'string' || input.realValue.length === 0) {
      return { ok: false, error: 'Credential value must be non-empty' };
    }
    const allowedHosts: string[] = [];
    const seenHosts = new Set<string>();
    for (const rawHost of input.allowedHosts ?? []) {
      if (typeof rawHost !== 'string') continue;
      const clean = sanitizeCredentialAllowedHost(rawHost);
      if (clean && !seenHosts.has(clean)) {
        seenHosts.add(clean);
        allowedHosts.push(clean);
      }
    }
    if (allowedHosts.length === 0) {
      return { ok: false, error: 'At least one valid public allowedHost is required' };
    }

    const methods: string[] = [];
    for (const m of input.methods ?? []) {
      const up = String(m).trim().toUpperCase();
      if (ALLOWED_HTTP_METHODS.has(up) && !methods.includes(up)) {
        methods.push(up);
      }
    }

    let setHeader: string | null = null;
    if (typeof input.setHeader === 'string' && input.setHeader.trim()) {
      const cleanHeader = input.setHeader.trim().toLowerCase();
      if (!VALID_HEADER_NAME_RE.test(cleanHeader) || HOP_BY_HOP_HEADERS.has(cleanHeader) || cleanHeader === 'host') {
        return { ok: false, error: `Invalid setHeader: ${input.setHeader}` };
      }
      setHeader = cleanHeader;
    }

    // Ensure envVar uniqueness across distinct bindings
    for (const existing of this.byId.values()) {
      if (existing.id !== id && existing.envVar === envVar) {
        return { ok: false, error: `Environment variable ${envVar} is already bound to ${existing.id}` };
      }
    }

    // Idempotent sentinel retention on re-register so running guest processes keep working
    const existing = this.byId.get(id);
    const sentinel = existing ? existing.sentinel : mintCredentialSentinel(input.realValue);
    const stored: StoredCredentialBinding = {
      id,
      envVar,
      sentinel,
      allowedHosts,
      methods,
      setHeader,
      configured: true,
      updatedAt: Date.now(),
      realValue: input.realValue,
    };
    this.byId.set(id, stored);
    this.bySentinel.set(sentinel, stored);
    return { ok: true, binding: this.toPublic(stored) };
  }

  remove(id: string): boolean {
    const cleanId = id.trim().toLowerCase();
    const existing = this.byId.get(cleanId);
    if (!existing) return false;
    this.byId.delete(cleanId);
    this.bySentinel.delete(existing.sentinel);
    return true;
  }

  listPublic(): PublicCredentialBinding[] {
    return [...this.byId.values()].map((b) => this.toPublic(b));
  }

  getGuestEnvMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const b of this.byId.values()) {
      out[b.envVar] = b.sentinel;
    }
    return out;
  }

  /**
   * Substitute matching sentinels inside HTTP request headers ONLY.
   * Rejects cross-host credential laundering when a sentinel for binding A is sent to a host outside A's allowlist.
   */
  applyToHeaders(
    headers: Record<string, string | string[] | undefined>,
    targetHost: string,
    method: string,
  ): {
    headers: Record<string, string | string[] | undefined>;
    substitutedIds: string[];
    launderingBlockedIds: string[];
    activeRealSecrets: string[];
  } {
    const upperMethod = method.toUpperCase();
    const out: Record<string, string | string[] | undefined> = {};
    const substitutedSet = new Set<string>();
    const launderingSet = new Set<string>();
    const activeSecrets: string[] = [];

    const matchesPolicy = (b: StoredCredentialBinding): boolean => {
      if (!matchesCredentialHost(targetHost, b.allowedHosts)) return false;
      if (b.methods.length > 0 && !b.methods.includes(upperMethod)) return false;
      return true;
    };

    const transformValue = (val: string): string => {
      if (!val.includes(CREDENTIAL_SENTINEL_PREFIX)) return val;
      let next = val;
      for (const [sentinel, binding] of this.bySentinel.entries()) {
        if (!next.includes(sentinel)) continue;
        if (matchesPolicy(binding)) {
          next = next.split(sentinel).join(binding.realValue);
          substitutedSet.add(binding.id);
          activeSecrets.push(binding.realValue);
        } else {
          launderingSet.add(binding.id);
        }
      }
      return next;
    };

    for (const [k, v] of Object.entries(headers)) {
      if (HOP_BY_HOP_HEADERS.has(k.toLowerCase())) continue;
      if (typeof v === 'string') {
        out[k] = transformValue(v);
      } else if (Array.isArray(v)) {
        out[k] = v.map(transformValue);
      } else {
        out[k] = v;
      }
    }

    // Apply direct `setHeader` bindings matching this host & method
    for (const binding of this.byId.values()) {
      if (!binding.setHeader || !matchesPolicy(binding)) continue;
      // Remove any existing case-variant of that header before setting
      for (const existingKey of Object.keys(out)) {
        if (existingKey.toLowerCase() === binding.setHeader) {
          delete out[existingKey];
        }
      }
      out[binding.setHeader] = binding.realValue;
      substitutedSet.add(binding.id);
      activeSecrets.push(binding.realValue);
    }

    return {
      headers: out,
      substitutedIds: [...substitutedSet],
      launderingBlockedIds: [...launderingSet],
      activeRealSecrets: activeSecrets,
    };
  }

  /**
   * Check whether a URL path or query string attempts to smuggle a sentinel outside headers.
   */
  findSentinelsInText(text: string): string[] {
    if (!text.includes(CREDENTIAL_SENTINEL_PREFIX)) return [];
    const hit: string[] = [];
    for (const [sentinel, binding] of this.bySentinel.entries()) {
      if (text.includes(sentinel)) hit.push(binding.id);
    }
    return hit;
  }

  private toPublic(b: StoredCredentialBinding): PublicCredentialBinding {
    return {
      id: b.id,
      envVar: b.envVar,
      sentinel: b.sentinel,
      allowedHosts: [...b.allowedHosts],
      methods: [...b.methods],
      setHeader: b.setHeader,
      configured: b.configured,
      updatedAt: b.updatedAt,
    };
  }
}

export interface CredentialSubstitutionProxyOptions {
  registry?: CredentialSentinelRegistry;
  host?: string;
  port?: number;
  allowLoopbackForTest?: boolean;
  lookupImpl?: DnsLookupFn;
}

/**
 * Host-side Zero-Custody Credential Substitution Proxy (inspired by smolvm & SuperHQ Auth Gateway).
 *
 * Guest requests hit `http://127.0.0.1:<port>/forward/<targetHost>/<path>` (or with `X-Hi0-Target-Host`).
 * The host:
 * 1. Rejects any sentinel smuggled in URL path or query string.
 * 2. Validates `targetHost` against DNS-rebinding SSRF guard (`resolveAndGuardHost`).
 * 3. Substitutes ONLY sentinels whose `allowedHosts` + `methods` authorize `targetHost`.
 * 4. Rejects cross-host credential laundering with HTTP 403 and records an audit entry.
 * 5. Never auto-follows HTTP redirects (prevents secret replay to redirect targets) and scrubs echoed secrets.
 */
export class CredentialSubstitutionProxy {
  readonly registry: CredentialSentinelRegistry;
  private readonly bindHost: string;
  private readonly requestedPort: number;
  private readonly allowLoopbackForTest: boolean;
  private readonly lookupImpl?: DnsLookupFn;
  private server: Server | null = null;
  private boundPort: number | null = null;
  private audit: CredentialAuditEvent[] = [];
  private nextAuditId = 1;

  constructor(options: CredentialSubstitutionProxyOptions = {}) {
    this.registry = options.registry ?? new CredentialSentinelRegistry();
    this.bindHost = options.host ?? '127.0.0.1';
    this.requestedPort = options.port ?? 0;
    this.allowLoopbackForTest = Boolean(options.allowLoopbackForTest);
    this.lookupImpl = options.lookupImpl;
  }

  async start(): Promise<{ port: number; url: string }> {
    if (this.server && this.boundPort !== null) {
      return { port: this.boundPort, url: `http://${this.bindHost}:${this.boundPort}` };
    }
    const server = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.requestedPort, this.bindHost, () => {
        server.off('error', reject);
        resolve();
      });
    });
    const addr = server.address();
    this.server = server;
    this.boundPort = typeof addr === 'object' && addr ? addr.port : this.requestedPort;
    return { port: this.boundPort, url: `http://${this.bindHost}:${this.boundPort}` };
  }

  async stop(): Promise<void> {
    const srv = this.server;
    this.server = null;
    this.boundPort = null;
    if (!srv) return;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  getStatus() {
    return {
      running: this.server !== null && this.boundPort !== null,
      port: this.boundPort,
      url: this.boundPort !== null ? `http://${this.bindHost}:${this.boundPort}` : null,
      bindingCount: this.registry.listPublic().length,
      auditCount: this.audit.length,
    };
  }

  getAuditEvents(limit?: number): CredentialAuditEvent[] {
    if (limit === undefined) return [...this.audit];
    return this.audit.slice(-Math.max(1, limit));
  }

  /**
   * Direct programmatic host-side fetch for Code Mode (`hi0.net.fetch`), sharing the exact same
   * egress allowlist, DNS-rebinding SSRF guard, header-only sentinel substitution, anti-laundering,
   * and response secret scrubbing as the HTTP proxy — works identically across macOS/WSL2/Docker
   * without exposing any LAN port or rebuilding the container image.
   */
  async executeHostFetch(input: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string | null;
    timeoutMs?: number;
    egressPolicy: NetworkEgressPolicy;
    onEgressViolation?: (ev: {
      method: 'HTTP';
      host: string;
      port: number;
      reason: EgressViolationReason;
      detail: string;
    }) => void;
  }): Promise<{
    ok: boolean;
    status: number;
    headers: Record<string, string>;
    body: string;
    json?: unknown;
    error?: string;
  }> {
    let parsed: URL;
    try {
      parsed = new URL(input.url);
    } catch {
      return { ok: false, status: 400, headers: {}, body: '', error: 'Invalid URL' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, status: 400, headers: {}, body: '', error: 'URL must not contain embedded credentials' };
    }
    if (parsed.protocol !== 'https:' && !(this.allowLoopbackForTest && parsed.protocol === 'http:')) {
      return { ok: false, status: 400, headers: {}, body: '', error: 'Only https:// URLs are supported' };
    }

    const method = (input.method ?? 'GET').toUpperCase();
    const targetHost = canonicalizeHostname(parsed.hostname);
    if (!targetHost) {
      return { ok: false, status: 400, headers: {}, body: '', error: 'Invalid target host' };
    }
    const targetPort = parsed.port
      ? Number.parseInt(parsed.port, 10)
      : parsed.protocol === 'https:'
        ? 443
        : 80;

    if (input.egressPolicy.mode === 'none') {
      input.onEgressViolation?.({
        method: 'HTTP',
        host: targetHost,
        port: targetPort,
        reason: 'egress_offline',
        detail: 'Network egress is set to offline (none)',
      });
      return { ok: false, status: 403, headers: {}, body: '', error: 'Blocked: network egress is offline' };
    }
    if (
      input.egressPolicy.mode === 'allowlist' &&
      !matchesAllowedDomain(targetHost, input.egressPolicy.allowedDomains)
    ) {
      input.onEgressViolation?.({
        method: 'HTTP',
        host: targetHost,
        port: targetPort,
        reason: 'domain_not_allowlisted',
        detail: `Domain ${targetHost} is not in allowlist`,
      });
      return {
        ok: false,
        status: 403,
        headers: {},
        body: '',
        error: `Blocked by network allowlist: ${targetHost}`,
      };
    }

    const forwardPath = `${parsed.pathname}${parsed.search}`;
    const urlHits = this.registry.findSentinelsInText(forwardPath);
    if (urlHits.length > 0) {
      this.recordAudit({
        outcome: 'blocked_laundering',
        targetHost,
        method,
        bindingIds: urlHits,
        detail: 'Credential sentinel is not allowed in URL path or query string',
      });
      return {
        ok: false,
        status: 403,
        headers: {},
        body: '',
        error: 'Credential sentinel rejected in URL path/query',
      };
    }

    const applied = this.registry.applyToHeaders(input.headers ?? {}, targetHost, method);
    if (applied.launderingBlockedIds.length > 0) {
      this.recordAudit({
        outcome: 'blocked_laundering',
        targetHost,
        method,
        bindingIds: applied.launderingBlockedIds,
        detail: `Sentinel not authorized for host ${targetHost} (${method})`,
      });
      return {
        ok: false,
        status: 403,
        headers: {},
        body: '',
        error: `Credential sentinel is not authorized for ${targetHost}`,
      };
    }

    const guarded = await resolveAndGuardHost(targetHost, {
      allowLoopbackForTest: this.allowLoopbackForTest,
      lookupImpl: this.lookupImpl,
    });
    if (!guarded.ok) {
      this.recordAudit({
        outcome: 'blocked_ssrf',
        targetHost,
        method,
        bindingIds: applied.substitutedIds,
        detail: guarded.detail,
      });
      input.onEgressViolation?.({
        method: 'HTTP',
        host: targetHost,
        port: targetPort,
        reason: guarded.reason,
        detail: guarded.detail,
      });
      return {
        ok: false,
        status: guarded.reason === 'dns_lookup_failed' ? 502 : 403,
        headers: {},
        body: '',
        error: `Target blocked: ${guarded.detail}`,
      };
    }

    if (applied.substitutedIds.length > 0) {
      this.recordAudit({
        outcome: 'substituted',
        targetHost,
        method,
        bindingIds: applied.substitutedIds,
        detail: `Injected ${applied.substitutedIds.length} host-scoped credential(s) via hi0.net.fetch`,
      });
    }

    const outHeaders: Record<string, string | string[] | undefined> = { ...applied.headers };
    outHeaders.host = parsed.host;
    const bodyBuf = typeof input.body === 'string' ? Buffer.from(input.body, 'utf8') : null;
    if (bodyBuf && !Object.keys(outHeaders).some((k) => k.toLowerCase() === 'content-length')) {
      outHeaders['content-length'] = String(bodyBuf.length);
    }

    const scrubStr = (text: string): string => {
      let out = text;
      for (const secret of applied.activeRealSecrets) {
        if (secret && out.includes(secret)) {
          out = out.split(secret).join('[REDACTED]');
        }
      }
      return out;
    };

    const reqFn = parsed.protocol === 'https:' ? httpsRequest : httpRequest;
    const timeoutMs = Math.max(1_000, Math.min(60_000, Math.round(input.timeoutMs ?? 20_000)));
    const MAX_RESP_BYTES = 2 * 1024 * 1024;

    return await new Promise((resolveFetch) => {
      const upReq = reqFn(
        {
          host: guarded.resolvedIp,
          port: targetPort,
          family: guarded.family,
          servername: targetHost,
          method,
          path: forwardPath,
          headers: outHeaders,
          timeout: timeoutMs,
        },
        (upRes) => {
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          upRes.on('data', (c) => {
            const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
            if (totalBytes < MAX_RESP_BYTES) {
              const take = buf.subarray(0, MAX_RESP_BYTES - totalBytes);
              chunks.push(take);
              totalBytes += take.length;
            }
          });
          upRes.on('end', () => {
            const status = upRes.statusCode ?? 502;
            const safeBody = scrubStr(Buffer.concat(chunks).toString('utf8'));
            const safeHeaders: Record<string, string> = {};
            for (const [hk, hv] of Object.entries(upRes.headers)) {
              if (typeof hv === 'string') safeHeaders[hk.toLowerCase()] = scrubStr(hv);
              else if (Array.isArray(hv)) safeHeaders[hk.toLowerCase()] = scrubStr(hv.join(', '));
            }
            let parsedJson: unknown;
            if ((safeHeaders['content-type'] ?? '').includes('application/json')) {
              try {
                parsedJson = JSON.parse(safeBody);
              } catch {
                // Non-JSON payload
              }
            }
            resolveFetch({
              ok: status >= 200 && status < 300,
              status,
              headers: safeHeaders,
              body: safeBody,
              ...(parsedJson !== undefined ? { json: parsedJson } : {}),
            });
          });
        },
      );
      upReq.once('error', (err) => {
        resolveFetch({
          ok: false,
          status: 502,
          headers: {},
          body: '',
          error: scrubStr(err instanceof Error ? err.message : String(err)),
        });
      });
      upReq.once('timeout', () => {
        upReq.destroy(new Error('Upstream request timed out'));
      });
      if (bodyBuf) upReq.write(bodyBuf);
      upReq.end();
    });
  }

  private recordAudit(input: Omit<CredentialAuditEvent, 'id' | 'timestamp'>): void {
    this.audit.push({
      id: this.nextAuditId++,
      timestamp: Date.now(),
      outcome: input.outcome,
      targetHost: sanitizeViolationText(input.targetHost, 128),
      method: input.method.toUpperCase(),
      bindingIds: input.bindingIds,
      detail: sanitizeViolationText(input.detail, 200),
    });
    if (this.audit.length > 100) {
      this.audit = this.audit.slice(-100);
    }
  }

  private parseTarget(req: IncomingMessage): {
    targetHost: string;
    targetPort: number;
    scheme: 'https' | 'http';
    forwardPath: string;
  } | null {
    const rawUrl = req.url ?? '/';
    const headerHost =
      typeof req.headers['x-hi0-target-host'] === 'string' ? req.headers['x-hi0-target-host'].trim() : '';
    const headerPortRaw =
      typeof req.headers['x-hi0-target-port'] === 'string' ? req.headers['x-hi0-target-port'].trim() : '';
    const headerSchemeRaw =
      typeof req.headers['x-hi0-target-scheme'] === 'string'
        ? req.headers['x-hi0-target-scheme'].trim().toLowerCase()
        : '';

    let targetHost = headerHost;
    let forwardPath = rawUrl;
    if (!targetHost) {
      const m = rawUrl.match(/^\/forward\/([^/?#]+)(\/.*|\?.*)?$/);
      if (!m) return null;
      targetHost = decodeURIComponent(m[1]!);
      forwardPath = m[2] || '/';
      if (!forwardPath.startsWith('/')) forwardPath = `/${forwardPath}`;
    }

    const cleanHost = canonicalizeHostname(targetHost);
    if (!cleanHost) return null;

    const scheme: 'https' | 'http' =
      this.allowLoopbackForTest && headerSchemeRaw === 'http' ? 'http' : 'https';
    const defaultPort = scheme === 'https' ? 443 : 80;
    const parsedPort = headerPortRaw ? Number.parseInt(headerPortRaw, 10) : defaultPort;
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return null;
    if (!this.allowLoopbackForTest && scheme !== 'https') return null;

    return { targetHost: cleanHost, targetPort: parsedPort, scheme, forwardPath };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const target = this.parseTarget(req);
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Missing or invalid target host (/forward/<host>/<path>)' }));
      return;
    }

    // 1. Reject sentinels smuggled into URL path or query string (headers-only policy)
    const urlHits = this.registry.findSentinelsInText(target.forwardPath);
    if (urlHits.length > 0) {
      this.recordAudit({
        outcome: 'blocked_laundering',
        targetHost: target.targetHost,
        method,
        bindingIds: urlHits,
        detail: 'Credential sentinel is not allowed in URL path or query string',
      });
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Credential sentinel rejected in URL path/query' }));
      return;
    }

    // 2. Apply header substitution & block cross-host laundering
    const applied = this.registry.applyToHeaders(req.headers, target.targetHost, method);
    if (applied.launderingBlockedIds.length > 0) {
      this.recordAudit({
        outcome: 'blocked_laundering',
        targetHost: target.targetHost,
        method,
        bindingIds: applied.launderingBlockedIds,
        detail: `Sentinel not authorized for host ${target.targetHost} (${method})`,
      });
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: false,
          error: `Credential sentinel is not authorized for ${target.targetHost}`,
        }),
      );
      return;
    }

    // 3. Anti-DNS-rebinding SSRF check before dialing
    const guarded = await resolveAndGuardHost(target.targetHost, {
      allowLoopbackForTest: this.allowLoopbackForTest,
      lookupImpl: this.lookupImpl,
    });
    if (!guarded.ok) {
      this.recordAudit({
        outcome: 'blocked_ssrf',
        targetHost: target.targetHost,
        method,
        bindingIds: applied.substitutedIds,
        detail: guarded.detail,
      });
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: `Target blocked: ${guarded.detail}` }));
      return;
    }

    if (applied.substitutedIds.length > 0) {
      this.recordAudit({
        outcome: 'substituted',
        targetHost: target.targetHost,
        method,
        bindingIds: applied.substitutedIds,
        detail: `Injected ${applied.substitutedIds.length} host-scoped credential(s)`,
      });
    }

    const outHeaders = { ...applied.headers };
    outHeaders.host =
      (target.scheme === 'https' && target.targetPort === 443) ||
      (target.scheme === 'http' && target.targetPort === 80)
        ? target.targetHost
        : `${target.targetHost}:${target.targetPort}`;

    const scrubText = (buf: Buffer): Buffer => {
      if (applied.activeRealSecrets.length === 0) return buf;
      let text = buf.toString('utf8');
      let changed = false;
      for (const secret of applied.activeRealSecrets) {
        if (secret && text.includes(secret)) {
          text = text.split(secret).join('[REDACTED]');
          changed = true;
        }
      }
      return changed ? Buffer.from(text, 'utf8') : buf;
    };

    const reqFn = target.scheme === 'https' ? httpsRequest : httpRequest;
    const upReq = reqFn(
      {
        host: guarded.resolvedIp,
        port: target.targetPort,
        family: guarded.family,
        servername: target.targetHost,
        method,
        path: target.forwardPath,
        headers: outHeaders,
        timeout: 25_000,
      },
      (upRes) => {
        const chunks: Buffer[] = [];
        upRes.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        upRes.on('end', () => {
          const rawBody = Buffer.concat(chunks);
          const safeBody = scrubText(rawBody);
          const safeHeaders: Record<string, string | string[] | undefined> = {};
          for (const [hk, hv] of Object.entries(upRes.headers)) {
            if (hk.toLowerCase() === 'content-length' || hk.toLowerCase() === 'transfer-encoding') continue;
            if (typeof hv === 'string') {
              safeHeaders[hk] = scrubText(Buffer.from(hv, 'utf8')).toString('utf8');
            } else if (Array.isArray(hv)) {
              safeHeaders[hk] = hv.map((item) => scrubText(Buffer.from(item, 'utf8')).toString('utf8'));
            } else {
              safeHeaders[hk] = hv;
            }
          }
          safeHeaders['content-length'] = String(safeBody.length);
          res.writeHead(upRes.statusCode ?? 502, safeHeaders);
          res.end(safeBody);
        });
      },
    );

    upReq.once('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      res.end(JSON.stringify({ ok: false, error: 'Upstream request failed' }));
    });
    upReq.once('timeout', () => upReq.destroy(new Error('Upstream timeout')));
    req.pipe(upReq);
  }
}
