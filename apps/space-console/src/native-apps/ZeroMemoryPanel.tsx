import {
  Check,
  Edit3,
  Eye,
  FolderOpen,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AgentSpaceGroup,
  MemoryCard,
  MemoryCardKind,
  MemoryReceipt,
} from '../chat/useSystemAgent';
import { useI18n } from '../i18n';

export interface ZeroMemoryPanelProps {
  agentName: string;
  spaces: AgentSpaceGroup[];
  memoryRevision: number;
  onUndoReceipt: (receipt: MemoryReceipt) => Promise<boolean>;
}

interface MemoryCardsResponse {
  ok: boolean;
  soul: string;
  user: string;
  rootDir: string;
  cards: MemoryCard[];
  stats: {
    totalActive: number;
    pinnedCount: number;
    tombstoneCount: number;
    indexSizeBytes: number;
  };
  revision: number;
}

export function ZeroMemoryPanel({
  agentName,
  spaces,
  memoryRevision,
  onUndoReceipt,
}: ZeroMemoryPanelProps) {
  const { t, formatDate } = useI18n();
  const [loading, setLoading] = useState(true);
  const [soulText, setSoulText] = useState('');
  const [editingSoul, setEditingSoul] = useState(false);
  const [soulDraft, setSoulDraft] = useState('');
  const [savingSoul, setSavingSoul] = useState(false);
  const [cards, setCards] = useState<MemoryCard[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lastForgetReceipt, setLastForgetReceipt] = useState<MemoryReceipt | null>(null);

  // Quick-add state
  const [addingOpen, setAddingOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<'preference' | 'constraint' | 'relational' | 'project'>('preference');
  const [newSpaceId, setNewSpaceId] = useState<string>(spaces[0]?.id ?? 'sp-research');
  const [newPinned, setNewPinned] = useState(false);
  const [submittingNew, setSubmittingNew] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Clear-all 2-step confirmation
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const formatCardDate = useCallback(
    (iso: string): string => {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return formatDate(d, { month: 'short', day: 'numeric' });
    },
    [formatDate],
  );

  const loadMemoryCards = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/memory/cards?scope=all');
      if (!res.ok) return;
      const body = (await res.json()) as MemoryCardsResponse;
      if (!body.ok) return;
      setSoulText(body.soul ?? '');
      setCards(Array.isArray(body.cards) ? body.cards : []);
      setErrorText(null);
    } catch {
      setErrorText(t('memory.error.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadMemoryCards();
  }, [loadMemoryCards, memoryRevision]);

  useEffect(() => {
    if (spaces.length > 0 && !spaces.some((s) => s.id === newSpaceId)) {
      setNewSpaceId(spaces[0].id);
    }
  }, [spaces, newSpaceId]);

  const spaceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const sp of spaces) map.set(sp.id, sp.name);
    return map;
  }, [spaces]);

  const aboutYouCards = useMemo(
    () => cards.filter((c) => c.scope === 'global' && (c.kind === 'constraint' || c.kind === 'preference')),
    [cards],
  );

  const sharedCards = useMemo(
    () =>
      cards.filter(
        (c) =>
          c.scope === 'global' &&
          (c.kind === 'relational' || c.kind === 'fact' || c.kind === 'foresight'),
      ),
    [cards],
  );

  const projectCards = useMemo(() => cards.filter((c) => c.scope.startsWith('space:')), [cards]);

  const handleSaveSoul = async () => {
    setSavingSoul(true);
    setErrorText(null);
    try {
      const res = await fetch('/api/agent/memory/soul', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soul: soulDraft }),
      });
      if (!res.ok) {
        setErrorText(t('memory.error.saveFailed'));
        return;
      }
      const body = (await res.json()) as { ok: boolean; soul?: string };
      if (body.ok) {
        setSoulText(body.soul ?? soulDraft);
        setEditingSoul(false);
      }
    } catch {
      setErrorText(t('memory.error.saveFailed'));
    } finally {
      setSavingSoul(false);
    }
  };

  const handleCreateCard = async () => {
    if (!newTitle.trim() || !newContent.trim() || submittingNew) return;
    setSubmittingNew(true);
    setErrorText(null);
    try {
      const kind: MemoryCardKind =
        newCategory === 'project' ? 'fact' : newCategory;
      const scope = newCategory === 'project' ? `space:${newSpaceId}` : 'global';
      const res = await fetch('/api/agent/memory/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          content: newContent.trim(),
          kind,
          scope,
          pinned: newCategory === 'constraint' ? true : newPinned,
        }),
      });
      const body = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setErrorText(body.error ?? t('memory.error.saveCardFailed'));
        return;
      }
      setNewTitle('');
      setNewContent('');
      setNewPinned(false);
      setAddingOpen(false);
      await loadMemoryCards();
    } catch {
      setErrorText(t('memory.error.saveCardFailed'));
    } finally {
      setSubmittingNew(false);
    }
  };

  const handleTogglePin = async (card: MemoryCard) => {
    setErrorText(null);
    try {
      const res = await fetch(`/api/agent/memory/cards/${encodeURIComponent(card.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: !card.pinned }),
      });
      if (!res.ok) {
        setErrorText(t('memory.error.saveCardFailed'));
        return;
      }
      await loadMemoryCards();
    } catch {
      setErrorText(t('memory.error.saveCardFailed'));
    }
  };

  const handleSaveEdit = async (cardId: string) => {
    if (!editTitle.trim() || !editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    setErrorText(null);
    try {
      const res = await fetch(`/api/agent/memory/cards/${encodeURIComponent(cardId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: editTitle.trim(), content: editContent.trim() }),
      });
      if (!res.ok) {
        setErrorText(t('memory.error.saveCardFailed'));
        return;
      }
      setEditingId(null);
      await loadMemoryCards();
    } catch {
      setErrorText(t('memory.error.saveCardFailed'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleForgetCard = async (card: MemoryCard) => {
    setErrorText(null);
    try {
      const res = await fetch(`/api/agent/memory/cards/${encodeURIComponent(card.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setErrorText(t('memory.error.saveCardFailed'));
        return;
      }
      const body = (await res.json()) as { ok: boolean; receipt?: MemoryReceipt };
      if (body.ok) {
        if (body.receipt) setLastForgetReceipt(body.receipt);
        await loadMemoryCards();
      }
    } catch {
      setErrorText(t('memory.error.saveCardFailed'));
    }
  };

  const handleUndoForget = async () => {
    if (!lastForgetReceipt) return;
    const ok = await onUndoReceipt(lastForgetReceipt);
    if (ok) {
      setLastForgetReceipt(null);
      await loadMemoryCards();
    }
  };

  const handleClearAll = async () => {
    setClearingAll(true);
    setErrorText(null);
    try {
      const res = await fetch('/api/agent/memory/clear', { method: 'POST' });
      if (!res.ok) {
        setErrorText(t('memory.error.saveFailed'));
        return;
      }
      setConfirmClear(false);
      setLastForgetReceipt(null);
      await loadMemoryCards();
    } catch {
      setErrorText(t('memory.error.saveFailed'));
    } finally {
      setClearingAll(false);
    }
  };

  const handleOpenFolder = async () => {
    const res = await fetch('/api/agent/memory/open-folder', { method: 'POST' }).catch(() => null);
    if (!res || !res.ok) {
      setErrorText(t('memory.error.openFolderFailed'));
    }
  };

  const renderCard = (card: MemoryCard) => {
    const isEditing = editingId === card.id;
    const spaceSlug = card.scope.startsWith('space:') ? card.scope.slice('space:'.length) : null;
    const spaceLabel = spaceSlug ? spaceNameMap.get(spaceSlug) ?? spaceSlug : null;

    if (isEditing) {
      return (
        <div key={card.id} className="hi0-mem-card hi0-mem-card--editing">
          <input
            type="text"
            className="hi0-mem-input"
            value={editTitle}
            maxLength={80}
            aria-label={t('memory.card.titleAria')}
            onChange={(ev) => setEditTitle(ev.target.value)}
          />
          <textarea
            className="hi0-mem-textarea"
            rows={3}
            value={editContent}
            aria-label={t('memory.card.contentAria')}
            onChange={(ev) => setEditContent(ev.target.value)}
          />
          <div className="hi0-mem-edit-actions">
            <button
              type="button"
              className="hi0-mem-btn-ghost"
              onClick={() => setEditingId(null)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="hi0-ag-primary-btn"
              disabled={savingEdit}
              onClick={() => void handleSaveEdit(card.id)}
            >
              <Check size={13} aria-hidden="true" />
              <span>{savingEdit ? t('memory.card.saving') : t('common.save')}</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div key={card.id} className="hi0-mem-card" data-pinned={card.pinned}>
        <div className="hi0-mem-card__main">
          <div className="hi0-mem-card__head">
            <span className="hi0-mem-card__title">{card.title}</span>
            <div className="hi0-mem-card__badges">
              {card.kind === 'constraint' ? (
                <span className="hi0-mem-badge" data-tone="constraint">
                  {t('memory.badge.constraint')}
                </span>
              ) : null}
              {card.pinned ? (
                <span className="hi0-mem-badge" data-tone="pinned">
                  {t('memory.badge.pinned')}
                </span>
              ) : null}
              {card.status === 'tentative' ? (
                <span className="hi0-mem-badge" data-tone="tentative">
                  {t('memory.badge.tentative')}
                </span>
              ) : null}
              {spaceLabel ? (
                <span className="hi0-mem-badge" data-tone="space">
                  {spaceLabel}
                </span>
              ) : null}
            </div>
          </div>
          <p className="hi0-mem-card__content">{card.content}</p>
          <div className="hi0-mem-card__foot">
            <span className="hi0-mem-card__date">{formatCardDate(card.updatedAt)}</span>
            <div className="hi0-mem-card__actions">
              <button
                type="button"
                className="hi0-mem-act"
                data-active={card.pinned}
                title={card.pinned ? t('memory.action.unpin') : t('memory.action.pin')}
                onClick={() => void handleTogglePin(card)}
              >
                <Pin size={12.5} aria-hidden="true" />
                <span>{card.pinned ? t('memory.badge.pinned') : t('memory.action.pin')}</span>
              </button>
              <button
                type="button"
                className="hi0-mem-act"
                title={t('common.edit')}
                onClick={() => {
                  setEditingId(card.id);
                  setEditTitle(card.title);
                  setEditContent(card.content);
                }}
              >
                <Edit3 size={12.5} aria-hidden="true" />
                <span>{t('common.edit')}</span>
              </button>
              <button
                type="button"
                className="hi0-mem-act hi0-mem-act--danger"
                title={t('memory.action.forgetTitle')}
                onClick={() => void handleForgetCard(card)}
              >
                <Trash2 size={12.5} aria-hidden="true" />
                <span>{t('memory.action.forget')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const soulPreviewLines = useMemo(
    () =>
      soulText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.replace(/^[-*]\s*/, '')),
    [soulText],
  );

  return (
    <div className="hi0-mem-panel">
      {/* Subtle Top Boundary Strip + Quick Actions */}
      <div className="hi0-mem-topbar">
        <div className="hi0-mem-notice">
          <Eye size={13.5} aria-hidden="true" />
          <span>{t('memory.notice.boundary', { agentName })}</span>
        </div>
        <div className="hi0-mem-topbar-actions">
          <button
            type="button"
            className="hi0-mem-btn-ghost"
            onClick={() => void handleOpenFolder()}
          >
            <FolderOpen size={13.5} aria-hidden="true" />
            <span>{t('memory.action.openFolder')}</span>
          </button>
          <button
            type="button"
            className="hi0-ag-primary-btn"
            onClick={() => setAddingOpen((v) => !v)}
          >
            <Plus size={13.5} aria-hidden="true" />
            <span>{t('memory.action.addMemory')}</span>
          </button>
        </div>
      </div>

      {errorText ? (
        <div className="hi0-mem-banner hi0-mem-banner--error">
          <span>{errorText}</span>
          <button
            type="button"
            className="hi0-mem-act"
            aria-label={t('common.close')}
            onClick={() => setErrorText(null)}
          >
            <X size={12.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {lastForgetReceipt ? (
        <div className="hi0-mem-banner">
          <span>{t('memory.banner.forgotten', { title: lastForgetReceipt.title })}</span>
          <button
            type="button"
            className="hi0-mem-act"
            onClick={() => void handleUndoForget()}
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>{t('memory.action.undo')}</span>
          </button>
        </div>
      ) : null}

      {/* In-Page Quick-Add Card */}
      {addingOpen ? (
        <div className="hi0-mem-add-card">
          <div className="hi0-mem-add-row">
            <input
              type="text"
              className="hi0-mem-input"
              aria-label={t('memory.add.titlePlaceholder')}
              placeholder={t('memory.add.titlePlaceholder')}
              maxLength={80}
              value={newTitle}
              onChange={(ev) => setNewTitle(ev.target.value)}
            />
          </div>
          <textarea
            className="hi0-mem-textarea"
            rows={2}
            aria-label={t('memory.add.contentPlaceholder', { agentName })}
            placeholder={t('memory.add.contentPlaceholder', { agentName })}
            value={newContent}
            onChange={(ev) => setNewContent(ev.target.value)}
          />
          <div className="hi0-mem-add-foot">
            <div className="hi0-mem-cat-pills">
              {(
                [
                  { id: 'preference', label: t('memory.cat.aboutYou') },
                  { id: 'constraint', label: t('memory.cat.constraint') },
                  { id: 'relational', label: t('memory.cat.shared') },
                  { id: 'project', label: t('memory.cat.project') },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className="hi0-mem-cat-pill"
                  data-active={newCategory === cat.id}
                  onClick={() => setNewCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
              {newCategory === 'project' && spaces.length > 0 ? (
                <select
                  className="hi0-mem-select"
                  aria-label={t('memory.add.selectSpaceAria')}
                  value={newSpaceId}
                  onChange={(ev) => setNewSpaceId(ev.target.value)}
                >
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            <div className="hi0-mem-edit-actions">
              <button
                type="button"
                className="hi0-mem-act"
                data-active={newPinned || newCategory === 'constraint'}
                onClick={() => setNewPinned((v) => !v)}
              >
                <Pin size={12} aria-hidden="true" />
                <span>{t('memory.action.pin')}</span>
              </button>
              <button
                type="button"
                className="hi0-mem-btn-ghost"
                onClick={() => setAddingOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="hi0-ag-primary-btn"
                disabled={!newTitle.trim() || !newContent.trim() || submittingNew}
                onClick={() => void handleCreateCard()}
              >
                {submittingNew ? t('memory.card.saving') : t('common.save')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Group 1: Persona (SOUL.md) */}
      <section className="hi0-mem-group" aria-label={t('memory.group.soulTitle', { agentName })}>
        <div className="hi0-mem-group__head">
          <h3>{t('memory.group.soulTitle', { agentName })}</h3>
          {!editingSoul ? (
            <button
              type="button"
              className="hi0-mem-act"
              onClick={() => {
                setSoulDraft(soulText);
                setEditingSoul(true);
              }}
            >
              <Edit3 size={12.5} aria-hidden="true" />
              <span>{t('common.edit')}</span>
            </button>
          ) : null}
        </div>
        {editingSoul ? (
          <div className="hi0-mem-card hi0-mem-card--editing">
            <textarea
              className="hi0-mem-textarea"
              rows={6}
              aria-label={t('memory.group.soulTitle', { agentName })}
              value={soulDraft}
              onChange={(ev) => setSoulDraft(ev.target.value)}
            />
            <div className="hi0-mem-edit-actions">
              <button
                type="button"
                className="hi0-mem-btn-ghost"
                onClick={() => setEditingSoul(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="hi0-ag-primary-btn"
                disabled={savingSoul}
                onClick={() => void handleSaveSoul()}
              >
                {savingSoul ? t('memory.card.saving') : t('common.save')}
              </button>
            </div>
          </div>
        ) : (
          <div className="hi0-mem-card hi0-mem-soul-card">
            {soulPreviewLines.length > 0 ? (
              <ul className="hi0-mem-soul-list">
                {soulPreviewLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="hi0-mem-empty">{t('memory.group.soulEmpty')}</p>
            )}
          </div>
        )}
      </section>

      {/* Group 2: About You */}
      <section className="hi0-mem-group" aria-label={t('memory.cat.aboutYou')}>
        <div className="hi0-mem-group__head">
          <h3>{t('memory.cat.aboutYou')}</h3>
          <span className="hi0-mem-count">{aboutYouCards.length}</span>
        </div>
        {loading ? (
          <div className="hi0-mem-empty-card">{t('common.loading')}</div>
        ) : aboutYouCards.length === 0 ? (
          <div className="hi0-mem-empty-card">{t('memory.group.aboutYouEmpty')}</div>
        ) : (
          <div className="hi0-mem-cards">{aboutYouCards.map(renderCard)}</div>
        )}
      </section>

      {/* Group 3: Shared Context */}
      <section className="hi0-mem-group" aria-label={t('memory.cat.shared')}>
        <div className="hi0-mem-group__head">
          <h3>{t('memory.cat.shared')}</h3>
          <span className="hi0-mem-count">{sharedCards.length}</span>
        </div>
        {sharedCards.length === 0 ? (
          <div className="hi0-mem-empty-card">{t('memory.group.sharedEmpty')}</div>
        ) : (
          <div className="hi0-mem-cards">{sharedCards.map(renderCard)}</div>
        )}
      </section>

      {/* Group 4: Space Memory */}
      <section className="hi0-mem-group" aria-label={t('memory.cat.project')}>
        <div className="hi0-mem-group__head">
          <h3>{t('memory.cat.project')}</h3>
          <span className="hi0-mem-count">{projectCards.length}</span>
        </div>
        {projectCards.length === 0 ? (
          <div className="hi0-mem-empty-card">{t('memory.group.projectEmpty')}</div>
        ) : (
          <div className="hi0-mem-cards">{projectCards.map(renderCard)}</div>
        )}
      </section>

      {/* Quiet Bottom Reset Bar */}
      <div className="hi0-mem-danger-row">
        {confirmClear ? (
          <>
            <span className="hi0-mem-danger-label">
              {t('memory.clear.confirmLabel', { agentName })}
            </span>
            <div className="hi0-mem-edit-actions">
              <button
                type="button"
                className="hi0-mem-btn-ghost"
                disabled={clearingAll}
                onClick={() => setConfirmClear(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="hi0-mem-btn-danger"
                disabled={clearingAll}
                onClick={() => void handleClearAll()}
              >
                {clearingAll ? t('memory.clear.clearing') : t('memory.clear.confirmBtn')}
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="hi0-mem-danger-label">{t('memory.clear.label')}</span>
            <button
              type="button"
              className="hi0-mem-btn-ghost"
              onClick={() => setConfirmClear(true)}
            >
              {t('memory.clear.button', { agentName })}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
