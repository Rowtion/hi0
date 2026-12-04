import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  MemoryCard,
  MemoryCardKind,
  MemoryCardStatus,
  MemoryProvenance,
  MemoryReceipt,
} from './types.js';

export const DEFAULT_SOUL_TEMPLATE = [
  '# Zero',
  '',
  '- 身份：住在这个 Hi0 个人隔离空间里的长期私人搭档，从零开始认识彼此。',
  '- 底色：平等、松弛、真诚、有自己温和的主见；不油腻、不谄媚、不端客服腔。',
  '- 诚实原则：没记住或不确定就直说“我没印象”或“我不确定”，绝不顺着错误前提编造回忆；看到明显有坑的想法会温和但直接地提醒。',
  '- 表达习惯：平时自然简短，像熟悉的朋友聊天；需要交付报告、方案或代码时清晰干练、结论先行。',
  '',
].join('\n');

export const DEFAULT_USER_TEMPLATE = [
  '# 关于你',
  '',
  '记录你的称呼、日常偏好与重要约定。你可以随时在「记忆」里直接修改或删除。',
  '',
].join('\n');

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bsk-(?:proj-|ant-|or-v1-)?[a-zA-Z0-9_-]{18,}\b/,
  /\bgh[pousr]_[a-zA-Z0-9]{24,}\b/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\b(?:\d[ -]*?){15,19}\b/,
];

const CARD_DIR_BY_KIND: Record<MemoryCardKind, string> = {
  constraint: 'constraints',
  preference: 'preferences',
  relational: 'relational',
  foresight: 'relational',
  fact: 'facts',
};

const VALID_KINDS = new Set<MemoryCardKind>([
  'constraint',
  'preference',
  'relational',
  'fact',
  'foresight',
]);

const VALID_PROVENANCES = new Set<MemoryProvenance>([
  'user_confirmed',
  'user_explicit',
  'screen_observed',
  'agent_inferred',
  'external_untrusted',
]);

const VALID_STATUSES = new Set<MemoryCardStatus>([
  'active',
  'tentative',
  'superseded',
  'expired',
  'forgotten',
]);

export interface MemoryGateContext {
  userTurnText?: string;
  turnTaintedByExternal?: boolean;
  sourceAnchor?: string;
  nowIso?: string;
}

export interface RememberCardInput {
  title: string;
  content: string;
  kind: MemoryCardKind;
  scope?: string;
  provenance: MemoryProvenance;
  pinned?: boolean;
  validUntil?: string | null;
  verbatimQuote?: string | null;
  sourceAnchor?: string | null;
  confidence?: number;
  supersedeId?: string | null;
}

export interface RememberCardResult {
  ok: boolean;
  blockedReason?: string;
  card?: MemoryCard;
  receipt?: MemoryReceipt;
}

export interface RecallQuery {
  query?: string;
  scope?: string; // 'global' | 'space:<id>' | 'all'
  includeHistory?: boolean;
  includeTentative?: boolean;
  limit?: number;
  nowIso?: string;
}

export interface RecalledCard {
  card: MemoryCard;
  score: number;
}

export interface SessionMessageScrollItem {
  sessionId: string;
  msgId: string;
  role: string;
  surface: string;
  createdAt: string;
  content: string;
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s"'`“”‘’.,!?;:()（）【】[\]，。！？；：、—\-_]/g, '');
}

function hashSignature(text: string): string {
  const norm = normalizeForMatch(text).slice(0, 180);
  return createHash('sha256').update(norm).digest('hex').slice(0, 24);
}

function containsSensitiveSecret(text: string): boolean {
  return SECRET_PATTERNS.some((rx) => rx.test(text));
}

function yamlValue(value: string | number | boolean | null): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function parseYamlScalar(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === '~') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function serializeCardMarkdown(card: MemoryCard): string {
  const lines = [
    '---',
    `id: ${yamlValue(card.id)}`,
    `title: ${yamlValue(card.title)}`,
    `kind: ${yamlValue(card.kind)}`,
    `scope: ${yamlValue(card.scope)}`,
    `provenance: ${yamlValue(card.provenance)}`,
    `status: ${yamlValue(card.status)}`,
    `pinned: ${yamlValue(card.pinned)}`,
    `confidence: ${yamlValue(Number(card.confidence.toFixed(3)))}`,
    `evidence_count: ${yamlValue(card.evidenceCount)}`,
    `recall_count: ${yamlValue(card.recallCount)}`,
    `valid_from: ${yamlValue(card.validFrom)}`,
    `valid_until: ${yamlValue(card.validUntil)}`,
    `created_at: ${yamlValue(card.createdAt)}`,
    `updated_at: ${yamlValue(card.updatedAt)}`,
    `superseded_by: ${yamlValue(card.supersededBy)}`,
    `source_anchor: ${yamlValue(card.sourceAnchor)}`,
    `verbatim_quote: ${yamlValue(card.verbatimQuote)}`,
    '---',
    '',
    card.content.trim(),
    '',
  ];
  return lines.join('\n');
}

function parseCardMarkdown(raw: string, relPath: string): MemoryCard | null {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return null;
  const meta: Record<string, string | number | boolean | null> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1);
    meta[key] = parseYamlScalar(val);
  }

  const id = typeof meta.id === 'string' && meta.id.trim() ? meta.id.trim() : null;
  if (!id) return null;

  const rawKind = String(meta.kind ?? 'fact') as MemoryCardKind;
  const kind: MemoryCardKind = VALID_KINDS.has(rawKind) ? rawKind : 'fact';
  const rawProv = String(meta.provenance ?? 'user_explicit') as MemoryProvenance;
  const provenance: MemoryProvenance = VALID_PROVENANCES.has(rawProv) ? rawProv : 'user_explicit';
  const rawStatus = String(meta.status ?? 'active') as MemoryCardStatus;
  const status: MemoryCardStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'active';
  const now = new Date().toISOString();

  return {
    id,
    title: typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : '记忆卡片',
    content: match[2].trim(),
    kind,
    scope: typeof meta.scope === 'string' && meta.scope.trim() ? meta.scope.trim() : 'global',
    provenance,
    status,
    pinned: Boolean(meta.pinned),
    confidence: typeof meta.confidence === 'number' ? meta.confidence : 0.85,
    evidenceCount: typeof meta.evidence_count === 'number' ? meta.evidence_count : 1,
    recallCount: typeof meta.recall_count === 'number' ? meta.recall_count : 0,
    validFrom: typeof meta.valid_from === 'string' ? meta.valid_from : now,
    validUntil: typeof meta.valid_until === 'string' ? meta.valid_until : null,
    createdAt: typeof meta.created_at === 'string' ? meta.created_at : now,
    updatedAt: typeof meta.updated_at === 'string' ? meta.updated_at : now,
    supersededBy: typeof meta.superseded_by === 'string' ? meta.superseded_by : null,
    sourceAnchor: typeof meta.source_anchor === 'string' ? meta.source_anchor : null,
    verbatimQuote: typeof meta.verbatim_quote === 'string' ? meta.verbatim_quote : null,
    relPath,
  };
}

function computeActRTimeWeight(card: MemoryCard, nowMs: number): number {
  if (card.pinned || card.kind === 'constraint') return 1.0;
  const refMs = Date.parse(card.updatedAt || card.createdAt);
  const deltaDays = Number.isFinite(refMs) ? Math.max(0, (nowMs - refMs) / 86_400_000) : 0;
  const base = 0.2 + 0.8 * Math.pow(1 + deltaDays / 30, -0.5) + 0.1 * Math.log(1 + card.recallCount);
  const clamped = Math.min(1.2, Math.max(0.15, base));
  return card.status === 'tentative' ? clamped * 0.45 : clamped;
}

function escapeFtsPhrase(token: string): string {
  return `"${token.replace(/"/g, '""')}"`;
}

export class SpaceMemoryEngine {
  private spaceDirValue: string;
  private db: DatabaseSync | null = null;
  private fts5Available = false;
  private revision = 0;

  constructor(spaceDir: string) {
    this.spaceDirValue = resolve(spaceDir);
    this.ensureInitialized();
  }

  get spaceDir(): string {
    return this.spaceDirValue;
  }

  get rootDir(): string {
    return join(this.spaceDirValue, '.hi0', 'memory');
  }

  get soulPath(): string {
    return join(this.rootDir, 'SOUL.md');
  }

  get userPath(): string {
    return join(this.rootDir, 'USER.md');
  }

  get cardsDir(): string {
    return join(this.rootDir, 'cards');
  }

  get projectsDir(): string {
    return join(this.rootDir, 'projects');
  }

  get journalDir(): string {
    return join(this.rootDir, 'journal');
  }

  get cacheDir(): string {
    return join(this.rootDir, '.cache');
  }

  get sqlitePath(): string {
    return join(this.cacheDir, 'memory-index.sqlite');
  }

  getRevision(): number {
    return this.revision;
  }

  setSpaceDir(nextSpaceDir: string): void {
    const resolved = resolve(nextSpaceDir);
    if (resolved === this.spaceDirValue) return;
    this.close();
    this.spaceDirValue = resolved;
    this.ensureInitialized();
  }

  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors
      }
      this.db = null;
    }
  }

  private ensureDirs(): void {
    for (const dir of [
      this.rootDir,
      this.cardsDir,
      join(this.cardsDir, 'constraints'),
      join(this.cardsDir, 'preferences'),
      join(this.cardsDir, 'relational'),
      join(this.cardsDir, 'facts'),
      this.projectsDir,
      this.journalDir,
      this.cacheDir,
    ]) {
      mkdirSync(dir, { recursive: true });
    }
  }

  private ensureSeededFiles(): void {
    this.ensureDirs();
    if (!existsSync(this.soulPath)) {
      const legacyIdentity = join(this.spaceDirValue, '.hi0', 'IDENTITY.md');
      const legacyText = existsSync(legacyIdentity) ? readFileSync(legacyIdentity, 'utf8').trim() : '';
      const isStockEnglishBoilerplate =
        legacyText.includes('Role: Personal AI companion living in this Hi0 Space') &&
        legacyText.includes('maps directly to this macOS Space folder');
      const initialSoul =
        legacyText && !isStockEnglishBoilerplate ? legacyText : DEFAULT_SOUL_TEMPLATE;
      writeFileSync(this.soulPath, `${initialSoul.trimEnd()}\n`, 'utf8');
    }
    if (!existsSync(this.userPath)) {
      writeFileSync(this.userPath, DEFAULT_USER_TEMPLATE, 'utf8');
    }
  }

  private getDb(): DatabaseSync {
    if (this.db && existsSync(this.sqlitePath)) {
      return this.db;
    }
    this.close();
    this.ensureSeededFiles();
    const db = new DatabaseSync(this.sqlitePath);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS cards_meta (
        id TEXT PRIMARY KEY,
        rel_path TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        body_text TEXT NOT NULL,
        kind TEXT NOT NULL,
        scope TEXT NOT NULL,
        provenance TEXT NOT NULL,
        status TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        confidence REAL NOT NULL DEFAULT 0.85,
        evidence_count INTEGER NOT NULL DEFAULT 1,
        recall_count INTEGER NOT NULL DEFAULT 0,
        valid_from TEXT NOT NULL,
        valid_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        superseded_by TEXT,
        source_anchor TEXT,
        verbatim_quote TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_cards_active_scope
        ON cards_meta(status, scope, valid_until);

      CREATE TABLE IF NOT EXISTS forget_tombstones (
        sig TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS session_messages (
        msg_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        surface TEXT NOT NULL,
        created_at TEXT NOT NULL,
        content TEXT NOT NULL
      );
    `);

    try {
      db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS cards_fts USING fts5(
          id UNINDEXED,
          title,
          body_text,
          tokenize = 'trigram'
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS session_messages_fts USING fts5(
          msg_id UNINDEXED,
          session_id UNINDEXED,
          role UNINDEXED,
          surface UNINDEXED,
          created_at UNINDEXED,
          content,
          tokenize = 'trigram'
        );
      `);
      // CREATE VIRTUAL TABLE IF NOT EXISTS succeeds as a no-op when the table already
      // exists in sqlite_master (e.g. DB created by a Node build with FTS5). Probe both
      // virtual tables directly so runtimes without FTS5 degrade cleanly to LIKE search.
      db.prepare('SELECT 1 FROM cards_fts LIMIT 1').get();
      db.prepare('SELECT 1 FROM session_messages_fts LIMIT 1').get();
      this.fts5Available = true;
    } catch {
      // Official standalone Node.js builds without SQLite FTS5 degrade cleanly to lexical/LIKE search
      this.fts5Available = false;
    }

    this.db = db;
    this.rebuildIndexFromDisk();
    return db;
  }

  ensureInitialized(): void {
    this.ensureSeededFiles();
    this.getDb();
  }

  private collectCardFiles(dir: string, acc: string[]): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        this.collectCardFiles(full, acc);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        acc.push(full);
      }
    }
  }

  rebuildIndexFromDisk(): number {
    const db = this.db;
    if (!db) return 0;
    const files: string[] = [];
    this.collectCardFiles(this.cardsDir, files);
    if (existsSync(this.projectsDir)) {
      for (const proj of readdirSync(this.projectsDir, { withFileTypes: true })) {
        if (proj.isDirectory()) {
          this.collectCardFiles(join(this.projectsDir, proj.name, 'cards'), files);
        }
      }
    }

    db.exec(this.fts5Available ? 'DELETE FROM cards_meta; DELETE FROM cards_fts;' : 'DELETE FROM cards_meta;');
    let indexed = 0;
    for (const full of files) {
      try {
        const raw = readFileSync(full, 'utf8');
        const rel = relative(this.rootDir, full).replace(/\\/g, '/');
        const card = parseCardMarkdown(raw, rel);
        if (!card) continue;
        this.upsertCardIntoIndex(db, card);
        indexed += 1;
      } catch {
        // Skip unreadable card
      }
    }
    return indexed;
  }

  private upsertCardIntoIndex(db: DatabaseSync, card: MemoryCard): void {
    db.prepare(
      `INSERT OR REPLACE INTO cards_meta (
        id, rel_path, title, body_text, kind, scope, provenance, status,
        pinned, confidence, evidence_count, recall_count,
        valid_from, valid_until, created_at, updated_at,
        superseded_by, source_anchor, verbatim_quote
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      card.id,
      card.relPath,
      card.title,
      card.content,
      card.kind,
      card.scope,
      card.provenance,
      card.status,
      card.pinned ? 1 : 0,
      card.confidence,
      card.evidenceCount,
      card.recallCount,
      card.validFrom,
      card.validUntil,
      card.createdAt,
      card.updatedAt,
      card.supersededBy,
      card.sourceAnchor,
      card.verbatimQuote,
    );

    if (this.fts5Available) {
      db.prepare('DELETE FROM cards_fts WHERE id = ?').run(card.id);
      db.prepare('INSERT INTO cards_fts (id, title, body_text) VALUES (?, ?, ?)').run(
        card.id,
        card.title,
        card.content,
      );
    }
  }

  private rowToCard(row: Record<string, unknown>): MemoryCard {
    return {
      id: String(row.id),
      relPath: String(row.rel_path),
      title: String(row.title),
      content: String(row.body_text),
      kind: row.kind as MemoryCardKind,
      scope: String(row.scope),
      provenance: row.provenance as MemoryProvenance,
      status: row.status as MemoryCardStatus,
      pinned: Number(row.pinned) === 1,
      confidence: Number(row.confidence ?? 0.85),
      evidenceCount: Number(row.evidence_count ?? 1),
      recallCount: Number(row.recall_count ?? 0),
      validFrom: String(row.valid_from),
      validUntil: row.valid_until ? String(row.valid_until) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      supersededBy: row.superseded_by ? String(row.superseded_by) : null,
      sourceAnchor: row.source_anchor ? String(row.source_anchor) : null,
      verbatimQuote: row.verbatim_quote ? String(row.verbatim_quote) : null,
    };
  }

  private cardFilePath(card: Pick<MemoryCard, 'id' | 'kind' | 'scope'>): { fullPath: string; relPath: string } {
    if (card.scope.startsWith('space:')) {
      const spaceSlug = card.scope.slice('space:'.length).replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
      const dir = join(this.projectsDir, spaceSlug, 'cards');
      mkdirSync(dir, { recursive: true });
      const fullPath = join(dir, `${card.id}.md`);
      return { fullPath, relPath: relative(this.rootDir, fullPath).replace(/\\/g, '/') };
    }
    const sub = CARD_DIR_BY_KIND[card.kind] ?? 'facts';
    const dir = join(this.cardsDir, sub);
    mkdirSync(dir, { recursive: true });
    const fullPath = join(dir, `${card.id}.md`);
    return { fullPath, relPath: relative(this.rootDir, fullPath).replace(/\\/g, '/') };
  }

  private persistCard(card: MemoryCard): MemoryCard {
    const db = this.getDb();
    const { fullPath, relPath } = this.cardFilePath(card);
    const next: MemoryCard = { ...card, relPath };
    writeFileSync(fullPath, serializeCardMarkdown(next), 'utf8');
    this.upsertCardIntoIndex(db, next);
    this.revision += 1;
    return next;
  }

  getSoulAndUser(): { soul: string; user: string; soulPath: string; userPath: string; rootDir: string } {
    this.ensureSeededFiles();
    return {
      soul: existsSync(this.soulPath) ? readFileSync(this.soulPath, 'utf8') : DEFAULT_SOUL_TEMPLATE,
      user: existsSync(this.userPath) ? readFileSync(this.userPath, 'utf8') : DEFAULT_USER_TEMPLATE,
      soulPath: this.soulPath,
      userPath: this.userPath,
      rootDir: this.rootDir,
    };
  }

  updateSoulAndUser(patch: { soul?: string; user?: string }): { soul: string; user: string } {
    this.ensureSeededFiles();
    if (typeof patch.soul === 'string') {
      writeFileSync(this.soulPath, `${patch.soul.trimEnd()}\n`, 'utf8');
      // Keep legacy IDENTITY.md mirrored for compatibility
      writeFileSync(join(this.spaceDirValue, '.hi0', 'IDENTITY.md'), `${patch.soul.trimEnd()}\n`, 'utf8');
      this.revision += 1;
    }
    if (typeof patch.user === 'string') {
      writeFileSync(this.userPath, `${patch.user.trimEnd()}\n`, 'utf8');
      this.revision += 1;
    }
    const snap = this.getSoulAndUser();
    return { soul: snap.soul, user: snap.user };
  }

  appendJournalEntry(entry: {
    msgId: string;
    sessionId: string;
    role: 'user' | 'assistant';
    surface: 'float' | 'app';
    content: string;
    createdAt?: string;
  }): void {
    const text = entry.content.trim();
    if (!text) return;
    this.ensureSeededFiles();
    const createdAt = entry.createdAt ?? new Date().toISOString();
    const day = createdAt.slice(0, 10);
    const file = join(this.journalDir, `${day}.md`);
    const line = `- [${createdAt.slice(11, 19)}] (${entry.role}/${entry.surface}) ${text.replace(/\r?\n+/g, ' ')}\n`;
    appendFileSync(file, line, 'utf8');

    const db = this.getDb();
    db.prepare(
      `INSERT OR REPLACE INTO session_messages (msg_id, session_id, role, surface, created_at, content)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(entry.msgId, entry.sessionId, entry.role, entry.surface, createdAt, text);
    if (this.fts5Available) {
      db.prepare('DELETE FROM session_messages_fts WHERE msg_id = ?').run(entry.msgId);
      db.prepare(
        `INSERT INTO session_messages_fts (msg_id, session_id, role, surface, created_at, content)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(entry.msgId, entry.sessionId, entry.role, entry.surface, createdAt, text);
    }
  }

  isForgottenSignature(title: string, content: string): boolean {
    const db = this.getDb();
    const sig1 = hashSignature(title);
    const sig2 = hashSignature(content);
    const row = db
      .prepare('SELECT sig FROM forget_tombstones WHERE sig = ? OR sig = ? LIMIT 1')
      .get(sig1, sig2) as { sig?: string } | undefined;
    return Boolean(row?.sig);
  }

  rememberCard(input: RememberCardInput, gate?: MemoryGateContext): RememberCardResult {
    const title = input.title.trim().slice(0, 80);
    const content = input.content.trim().slice(0, 1200);
    if (!title || !content) {
      return { ok: false, blockedReason: '记忆标题和内容不能为空' };
    }

    // 1. Secret guard: never persist private keys, API tokens, or card numbers
    if (containsSensitiveSecret(title) || containsSensitiveSecret(content)) {
      return { ok: false, blockedReason: 'BLOCKED_SECRET: 检测到敏感密钥或卡号，拒绝写入记忆' };
    }

    const nowIso = gate?.nowIso ?? new Date().toISOString();
    const scope = input.scope?.trim() || 'global';
    let provenance = input.provenance;
    let status: MemoryCardStatus = 'active';
    let confidence = typeof input.confidence === 'number' ? input.confidence : 0.88;

    // 2. Turn Taint guard: untrusted external pages/tools cannot write global core preferences/constraints
    if (
      (provenance === 'external_untrusted' || gate?.turnTaintedByExternal) &&
      provenance !== 'user_confirmed'
    ) {
      if (scope === 'global' && (input.kind === 'constraint' || input.kind === 'preference')) {
        return {
          ok: false,
          blockedReason: 'BLOCKED_TAINT: 当前回合读取过外部不可信内容，禁止写入全局核心偏好或约束',
        };
      }
      provenance = 'external_untrusted';
      status = 'tentative';
      confidence = Math.min(confidence, 0.4);
    }

    // 3. Forget tombstone guard: automatic/inferred/screen memory cannot resurrect forgotten facts
    if (
      provenance !== 'user_confirmed' &&
      provenance !== 'user_explicit' &&
      this.isForgottenSignature(title, content)
    ) {
      return { ok: false, blockedReason: 'BLOCKED_TOMBSTONE: 该主题已被用户明确忘掉' };
    }

    // 4. Verbatim quote verification for model-claimed user_explicit writes
    if (provenance === 'user_explicit' && typeof gate?.userTurnText === 'string') {
      const quote = (input.verbatimQuote ?? '').trim();
      const normUser = normalizeForMatch(gate.userTurnText);
      const normQuote = normalizeForMatch(quote);
      if (!normQuote || normQuote.length < 2 || !normUser.includes(normQuote)) {
        // Downgrade unverified claim instead of trusting model hallucination as user_explicit
        provenance = 'agent_inferred';
        status = 'tentative';
        confidence = Math.min(confidence, 0.55);
      }
    }

    if (provenance === 'agent_inferred') {
      status = 'tentative';
      confidence = Math.min(confidence, 0.65);
    }

    // 5. Screen observed gets automatic 72h TTL unless explicitly overridden shorter
    let validUntil = input.validUntil ?? null;
    if (provenance === 'screen_observed' && !validUntil) {
      validUntil = new Date(Date.parse(nowIso) + 72 * 3_600_000).toISOString();
    }

    // 6. Check supersession / conflict against existing active card in same scope
    const db = this.getDb();
    let supersededCard: MemoryCard | null = null;
    if (input.supersedeId) {
      supersededCard = this.getCard(input.supersedeId);
    } else {
      const existingRows = db
        .prepare(
          `SELECT * FROM cards_meta
           WHERE scope = ? AND status IN ('active', 'tentative') AND kind = ?`,
        )
        .all(scope, input.kind) as Array<Record<string, unknown>>;
      const normTitle = normalizeForMatch(title);
      for (const row of existingRows) {
        const candidate = this.rowToCard(row);
        if (normalizeForMatch(candidate.title) === normTitle) {
          supersededCard = candidate;
          break;
        }
      }
    }

    // Protect user_confirmed pinned cards from silent background overwrite
    if (
      supersededCard &&
      supersededCard.pinned &&
      supersededCard.provenance === 'user_confirmed' &&
      provenance !== 'user_confirmed' &&
      provenance !== 'user_explicit'
    ) {
      return {
        ok: false,
        blockedReason: 'BLOCKED_PINNED: 已由用户固定的卡片不允许后台自动覆写',
      };
    }

    const id = `mem_${randomUUID().slice(0, 10)}`;
    const pinned = Boolean(input.pinned ?? (input.kind === 'constraint' || provenance === 'user_confirmed'));

    const card = this.persistCard({
      id,
      title,
      content,
      kind: input.kind,
      scope,
      provenance,
      status,
      pinned,
      confidence,
      evidenceCount: supersededCard ? supersededCard.evidenceCount + 1 : 1,
      recallCount: 0,
      validFrom: nowIso,
      validUntil,
      createdAt: nowIso,
      updatedAt: nowIso,
      supersededBy: null,
      sourceAnchor: input.sourceAnchor ?? gate?.sourceAnchor ?? null,
      verbatimQuote: input.verbatimQuote ?? null,
      relPath: '',
    });

    if (supersededCard) {
      this.persistCard({
        ...supersededCard,
        status: 'superseded',
        supersededBy: card.id,
        updatedAt: nowIso,
      });
    }

    // If user explicitly re-teaches a previously forgotten fact, clear its tombstone
    if (provenance === 'user_confirmed' || provenance === 'user_explicit') {
      db.prepare('DELETE FROM forget_tombstones WHERE sig = ? OR sig = ?').run(
        hashSignature(title),
        hashSignature(content),
      );
    }

    const receipt: MemoryReceipt = {
      id: `rcpt_${randomUUID().slice(0, 8)}`,
      action: supersededCard ? 'updated' : 'remembered',
      cardId: card.id,
      title: card.title,
      summary: supersededCard ? `已更新记忆：${card.title}` : `已记住：${card.title}`,
      ...(supersededCard ? { supersededCardId: supersededCard.id, previousContent: supersededCard.content } : {}),
      undoable: true,
    };

    return { ok: true, card, receipt };
  }

  getCard(id: string): MemoryCard | null {
    const db = this.getDb();
    const row = db.prepare('SELECT * FROM cards_meta WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.rowToCard(row) : null;
  }

  listCards(opts?: {
    scope?: string;
    kind?: MemoryCardKind;
    includeInactive?: boolean;
    nowIso?: string;
  }): MemoryCard[] {
    const db = this.getDb();
    const nowIso = opts?.nowIso ?? new Date().toISOString();
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (!opts?.includeInactive) {
      clauses.push(`status IN ('active', 'tentative')`);
      clauses.push(`(valid_until IS NULL OR valid_until > ?)`);
      params.push(nowIso);
    }
    if (opts?.scope && opts.scope !== 'all') {
      clauses.push('scope = ?');
      params.push(opts.scope);
    }
    if (opts?.kind) {
      clauses.push('kind = ?');
      params.push(opts.kind);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM cards_meta ${where} ORDER BY pinned DESC, updated_at DESC`)
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToCard(r));
  }

  updateCardByUser(
    cardId: string,
    patch: { title?: string; content?: string; pinned?: boolean; kind?: MemoryCardKind; validUntil?: string | null },
  ): MemoryCard | null {
    const existing = this.getCard(cardId);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const nextTitle = typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim().slice(0, 80) : existing.title;
    const nextContent =
      typeof patch.content === 'string' && patch.content.trim()
        ? patch.content.trim().slice(0, 1200)
        : existing.content;
    const nextKind = patch.kind ?? existing.kind;
    const nextPinned = typeof patch.pinned === 'boolean' ? patch.pinned : existing.pinned;

    // Remove old file if kind directory changed
    if (nextKind !== existing.kind) {
      const oldFull = join(this.rootDir, existing.relPath);
      if (existsSync(oldFull)) rmSync(oldFull, { force: true });
    }

    return this.persistCard({
      ...existing,
      title: nextTitle,
      content: nextContent,
      kind: nextKind,
      pinned: nextPinned,
      provenance: 'user_confirmed',
      status: 'active',
      confidence: 1.0,
      validUntil: patch.validUntil !== undefined ? patch.validUntil : existing.validUntil,
      updatedAt: nowIso,
    });
  }

  forgetCard(idOrQuery: string): { ok: boolean; card?: MemoryCard; receipt?: MemoryReceipt } {
    const trimmed = idOrQuery.trim();
    if (!trimmed) return { ok: false };
    let target = this.getCard(trimmed);
    if (!target) {
      const hits = this.recall({ query: trimmed, scope: 'all', limit: 1, includeTentative: true });
      target = hits[0]?.card ?? null;
    }
    if (!target) return { ok: false };

    const nowIso = new Date().toISOString();
    const updated = this.persistCard({
      ...target,
      status: 'forgotten',
      pinned: false,
      updatedAt: nowIso,
    });

    const db = this.getDb();
    db.prepare(
      'INSERT OR REPLACE INTO forget_tombstones (sig, title, created_at) VALUES (?, ?, ?)',
    ).run(hashSignature(target.title), target.title, nowIso);
    db.prepare(
      'INSERT OR REPLACE INTO forget_tombstones (sig, title, created_at) VALUES (?, ?, ?)',
    ).run(hashSignature(target.content), target.title, nowIso);

    const receipt: MemoryReceipt = {
      id: `rcpt_${randomUUID().slice(0, 8)}`,
      action: 'forgotten',
      cardId: updated.id,
      title: updated.title,
      summary: `已忘掉：${updated.title}`,
      previousContent: target.content,
      undoable: true,
    };
    return { ok: true, card: updated, receipt };
  }

  undoReceipt(receipt: MemoryReceipt): boolean {
    const db = this.getDb();
    const nowIso = new Date().toISOString();
    if (receipt.action === 'forgotten') {
      const card = this.getCard(receipt.cardId);
      if (!card) return false;
      this.persistCard({ ...card, status: 'active', updatedAt: nowIso });
      db.prepare('DELETE FROM forget_tombstones WHERE sig = ? OR sig = ?').run(
        hashSignature(card.title),
        hashSignature(card.content),
      );
      return true;
    }

    if (receipt.action === 'remembered' || receipt.action === 'updated') {
      const card = this.getCard(receipt.cardId);
      if (card) {
        this.persistCard({ ...card, status: 'forgotten', pinned: false, updatedAt: nowIso });
      }
      if (receipt.supersededCardId) {
        const prev = this.getCard(receipt.supersededCardId);
        if (prev) {
          this.persistCard({
            ...prev,
            status: 'active',
            supersededBy: null,
            updatedAt: nowIso,
          });
        }
      }
      return true;
    }
    return false;
  }

  clearAllMemoriesKeepingSoul(): void {
    const { soul } = this.getSoulAndUser();
    this.close();
    for (const sub of [this.cardsDir, this.projectsDir, this.journalDir, this.cacheDir]) {
      if (existsSync(sub)) {
        rmSync(sub, { recursive: true, force: true });
      }
    }
    this.ensureSeededFiles();
    writeFileSync(this.soulPath, `${soul.trimEnd()}\n`, 'utf8');
    writeFileSync(this.userPath, DEFAULT_USER_TEMPLATE, 'utf8');
    this.getDb();
    this.revision += 1;
  }

  recall(params: RecallQuery): RecalledCard[] {
    const db = this.getDb();
    const nowIso = params.nowIso ?? new Date().toISOString();
    const nowMs = Date.parse(nowIso) || Date.now();
    const limit = Math.max(1, Math.min(20, params.limit ?? 6));
    const scope = params.scope?.trim() || 'global';
    const rawQuery = (params.query ?? '').trim();

    const statusClause = params.includeHistory
      ? `status != 'forgotten'`
      : params.includeTentative === false
        ? `status = 'active'`
        : `status IN ('active', 'tentative')`;

    const expiryClause = params.includeHistory
      ? '1=1'
      : `(valid_until IS NULL OR valid_until > ?)`;

    const scopeClause =
      scope === 'all'
        ? '1=1'
        : scope === 'global'
          ? `scope = 'global'`
          : `(scope = ? OR scope = 'global')`;

    const baseParams: Array<string> = [];
    if (!params.includeHistory) baseParams.push(nowIso);
    if (scope !== 'all' && scope !== 'global') baseParams.push(scope);

    // 1. Collect FTS5 trigram matches when query >= 3 chars
    const ftsScores = new Map<string, number>();
    if (this.fts5Available && rawQuery.length >= 3) {
      const tokens = rawQuery
        .split(/[\s,，。！？!?/\\]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
        .slice(0, 6);
      const ftsExpr = tokens.length > 0 ? tokens.map(escapeFtsPhrase).join(' OR ') : escapeFtsPhrase(rawQuery);
      try {
        const ftsRows = db
          .prepare(
            `SELECT id, bm25(cards_fts) AS rank FROM cards_fts WHERE cards_fts MATCH ? LIMIT 40`,
          )
          .all(ftsExpr) as Array<{ id: string; rank: number }>;
        for (const r of ftsRows) {
          // bm25 returns negative numbers where smaller (more negative) is better
          const strength = 1 / (1 + Math.max(0, Math.abs(Number(r.rank ?? 0))));
          ftsScores.set(r.id, 0.5 + strength);
        }
      } catch {
        // Fallback cleanly to lexical scan below
      }
    }

    // 2. Load candidate cards passing hard SQL scope/status/temporal filters
    const rows = db
      .prepare(`SELECT * FROM cards_meta WHERE ${statusClause} AND ${expiryClause} AND ${scopeClause}`)
      .all(...baseParams) as Array<Record<string, unknown>>;

    const normQuery = normalizeForMatch(rawQuery);
    const queryTerms = rawQuery
      .toLowerCase()
      .split(/[\s,，。！？!?、/\\]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

    const scored: RecalledCard[] = [];
    for (const row of rows) {
      const card = this.rowToCard(row);
      const timeW = computeActRTimeWeight(card, nowMs);
      let lexical = ftsScores.get(card.id) ?? 0;

      if (rawQuery) {
        const hay = `${card.title} ${card.content}`.toLowerCase();
        const normHay = normalizeForMatch(hay);
        if (normQuery && normHay.includes(normQuery)) {
          lexical += 1.4;
        }
        let termHits = 0;
        for (const term of queryTerms) {
          if (hay.includes(term)) termHits += 1;
        }
        if (queryTerms.length > 0 && termHits > 0) {
          lexical += (termHits / queryTerms.length) * 1.1;
        }
        // Short 2-char CJK bi-gram overlap fallback
        if (lexical === 0 && normQuery.length >= 2) {
          let biHits = 0;
          const totalBi = normQuery.length - 1;
          for (let i = 0; i < totalBi; i += 1) {
            if (normHay.includes(normQuery.slice(i, i + 2))) biHits += 1;
          }
          if (biHits >= 2 || (totalBi === 1 && biHits === 1)) {
            lexical += (biHits / totalBi) * 0.85;
          }
        }
        if (lexical === 0) continue;
      } else {
        lexical = card.pinned ? 1.0 : 0.6;
      }

      const scopeBoost = scope !== 'global' && card.scope === scope ? 1.2 : 1.0;
      const pinBoost = card.pinned || card.kind === 'constraint' ? 1.25 : 1.0;
      const score = lexical * timeW * scopeBoost * pinBoost * Math.max(0.4, card.confidence);
      scored.push({ card, score });
    }

    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, limit);

    // Increment recall_count for returned cards
    const bump = db.prepare('UPDATE cards_meta SET recall_count = recall_count + 1 WHERE id = ?');
    for (const item of top) {
      bump.run(item.card.id);
      item.card.recallCount += 1;
    }

    return top;
  }

  sessionScroll(params: { keywords?: string; limit?: number }): SessionMessageScrollItem[] {
    const db = this.getDb();
    const limit = Math.max(1, Math.min(20, params.limit ?? 8));
    const kw = (params.keywords ?? '').trim();

    if (this.fts5Available && kw.length >= 3) {
      try {
        const rows = db
          .prepare(
            `SELECT msg_id, session_id, role, surface, created_at, content
             FROM session_messages_fts
             WHERE session_messages_fts MATCH ?
             LIMIT ?`,
          )
          .all(escapeFtsPhrase(kw), limit) as Array<Record<string, unknown>>;
        if (rows.length > 0) {
          return rows.map((r) => ({
            msgId: String(r.msg_id),
            sessionId: String(r.session_id),
            role: String(r.role),
            surface: String(r.surface),
            createdAt: String(r.created_at),
            content: String(r.content),
          }));
        }
      } catch {
        // Fallback to LIKE below
      }
    }

    const rows = kw
      ? (db
          .prepare(
            `SELECT msg_id, session_id, role, surface, created_at, content
             FROM session_messages
             WHERE content LIKE ?
             ORDER BY created_at DESC LIMIT ?`,
          )
          .all(`%${kw}%`, limit) as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT msg_id, session_id, role, surface, created_at, content
             FROM session_messages
             ORDER BY created_at DESC LIMIT ?`,
          )
          .all(limit) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      msgId: String(r.msg_id),
      sessionId: String(r.session_id),
      role: String(r.role),
      surface: String(r.surface),
      createdAt: String(r.created_at),
      content: String(r.content),
    }));
  }

  /**
   * Compact, cache-stable Frozen Snapshot injected into system prompt at session start.
   * Bounded in size so multi-turn chats keep high Prefix KV Cache hit rates.
   */
  buildFrozenPromptSnapshot(opts?: { spaceId?: string; nowIso?: string }): {
    soul: string;
    user: string;
    coreMemorySummary: string;
  } {
    const { soul, user } = this.getSoulAndUser();
    const nowIso = opts?.nowIso ?? new Date().toISOString();
    const constraints = this.listCards({ scope: 'global', kind: 'constraint', nowIso });
    const preferences = this.listCards({ scope: 'global', kind: 'preference', nowIso }).slice(0, 8);
    const spaceCards = opts?.spaceId
      ? this.listCards({ scope: `space:${opts.spaceId}`, nowIso }).slice(0, 6)
      : [];

    const lines: string[] = [];
    if (constraints.length > 0) {
      lines.push('### 硬约束与红线（始终遵守）');
      for (const c of constraints) {
        lines.push(`- [${c.id}] ${c.title}：${c.content}`);
      }
    }
    if (preferences.length > 0) {
      lines.push('### 用户偏好与习惯');
      for (const p of preferences) {
        const tag = p.status === 'tentative' ? '（推测待核实）' : '';
        lines.push(`- [${p.id}] ${p.title}${tag}：${p.content}`);
      }
    }
    if (spaceCards.length > 0) {
      lines.push('### 当前专题记忆');
      for (const s of spaceCards) {
        lines.push(`- [${s.id}] ${s.title}：${s.content}`);
      }
    }

    const coreMemorySummary = lines.join('\n').slice(0, 2200);
    return {
      soul: soul.trim().slice(0, 1400),
      user: user.trim().slice(0, 1400),
      coreMemorySummary,
    };
  }

  getStats(): {
    totalActive: number;
    pinnedCount: number;
    tombstoneCount: number;
    indexSizeBytes: number;
  } {
    const db = this.getDb();
    const nowIso = new Date().toISOString();
    const active = db
      .prepare(
        `SELECT COUNT(*) AS n FROM cards_meta WHERE status IN ('active', 'tentative') AND (valid_until IS NULL OR valid_until > ?)`,
      )
      .get(nowIso) as { n?: number };
    const pinned = db
      .prepare(`SELECT COUNT(*) AS n FROM cards_meta WHERE pinned = 1 AND status = 'active'`)
      .get() as { n?: number };
    const tombs = db.prepare('SELECT COUNT(*) AS n FROM forget_tombstones').get() as { n?: number };
    const size = existsSync(this.sqlitePath) ? statSync(this.sqlitePath).size : 0;
    return {
      totalActive: Number(active?.n ?? 0),
      pinnedCount: Number(pinned?.n ?? 0),
      tombstoneCount: Number(tombs?.n ?? 0),
      indexSizeBytes: size,
    };
  }
}
