import { FolderOpen, Layers, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDate, t as translate, useI18n } from '../i18n';
import {
  ArcAlert,
  ArcBadge,
  ArcButton,
  ArcEmptyState,
  ArcInput,
  ArcSegmentedControl,
  ArcTextarea,
} from '../ui/arc';
import {
  openInFinder,
  type AgentMemoryResponse,
  type AgentRemindersResponse,
  type AgentSkillsResponse,
  type SpaceReminderItem,
  type SpaceSkillItem,
} from './space-types';

export interface SpaceSoulSectionProps {
  settingsOpen: boolean;
  revision?: number;
  onChanged: () => void;
}

type SoulSubTab = 'memory' | 'skills' | 'reminders';

function formatSchedule(item: SpaceReminderItem): string {
  if (item.schedule.kind === 'interval') {
    return translate('settings.soul.everyMinutes', { minutes: item.schedule.everyMinutes });
  }
  const date = new Date(item.schedule.runAt);
  return Number.isNaN(date.getTime())
    ? item.schedule.runAt
    : formatDate(date, { dateStyle: 'medium', timeStyle: 'short' });
}

export function SpaceSoulSection({
  settingsOpen,
  revision = 0,
  onChanged,
}: SpaceSoulSectionProps) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<SoulSubTab>('memory');
  const [identity, setIdentity] = useState('');
  const [memory, setMemory] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);
  const [memoryStatus, setMemoryStatus] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const [skills, setSkills] = useState<SpaceSkillItem[]>([]);

  const [reminders, setReminders] = useState<SpaceReminderItem[]>([]);
  const [reminderTitle, setReminderTitle] = useState('');
  const [reminderPrompt, setReminderPrompt] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState('30');
  const [addingReminder, setAddingReminder] = useState(false);
  const [reminderError, setReminderError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [memRes, skillsRes, remRes] = await Promise.all([
      fetch('/api/agent/memory').catch(() => null),
      fetch('/api/agent/skills').catch(() => null),
      fetch('/api/agent/reminders').catch(() => null),
    ]);

    if (memRes?.ok) {
      const data = (await memRes.json().catch(() => null)) as AgentMemoryResponse | null;
      if (data?.ok) {
        setIdentity(data.identity ?? '');
        setMemory(data.memory ?? '');
      }
    }

    if (skillsRes?.ok) {
      const data = (await skillsRes.json().catch(() => null)) as AgentSkillsResponse | null;
      if (data?.ok && Array.isArray(data.skills)) {
        setSkills(data.skills);
      }
    }

    if (remRes?.ok) {
      const data = (await remRes.json().catch(() => null)) as AgentRemindersResponse | null;
      if (data?.ok && Array.isArray(data.reminders)) {
        setReminders(data.reminders);
      }
    }
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    setMemoryStatus(null);
    setReminderError(null);
    void loadAll();
  }, [settingsOpen, revision, loadAll]);

  async function handleSaveMemory() {
    setSavingMemory(true);
    setMemoryStatus(null);
    try {
      const res = await fetch('/api/agent/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity, memory }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as AgentMemoryResponse;
      if (!res.ok || !data.ok) {
        setMemoryStatus({ ok: false, message: data.error ?? t('settings.soul.saveFailed') });
        return;
      }
      setIdentity(data.identity);
      setMemory(data.memory);
      setMemoryStatus({ ok: true, message: t('settings.soul.memorySaved') });
      onChanged();
    } catch {
      setMemoryStatus({ ok: false, message: t('settings.mcp.cannotReachService') });
    } finally {
      setSavingMemory(false);
    }
  }

  async function handleAddReminder(ev: FormEvent) {
    ev.preventDefault();
    const title = reminderTitle.trim();
    const prompt = reminderPrompt.trim();
    const everyMinutes = Number(reminderMinutes);
    if (!title || !prompt || !Number.isFinite(everyMinutes) || everyMinutes < 1) {
      setReminderError(t('settings.soul.reminderInvalid'));
      return;
    }

    setAddingReminder(true);
    setReminderError(null);
    try {
      const res = await fetch('/api/agent/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          prompt,
          everyMinutes: Math.round(everyMinutes),
        }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        reminder?: SpaceReminderItem;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.reminder) {
        setReminderError(data.error ?? t('settings.soul.addFailed'));
        return;
      }
      setReminders((prev) => [...prev, data.reminder!]);
      setReminderTitle('');
      setReminderPrompt('');
      onChanged();
    } catch {
      setReminderError(t('settings.mcp.cannotReachService'));
    } finally {
      setAddingReminder(false);
    }
  }

  async function handleDeleteReminder(id: string) {
    setReminderError(null);
    try {
      const res = await fetch(`/api/agent/reminders?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setReminderError(t('settings.soul.deleteFailed'));
        return;
      }
      setReminders((prev) => prev.filter((item) => item.id !== id));
      onChanged();
    } catch {
      setReminderError(t('settings.mcp.cannotReachService'));
    }
  }

  return (
    <div className="hi0-pref-stack">
      <ArcSegmentedControl
        label={t('settings.soul.tabsAria')}
        value={subTab}
        onValueChange={(next) => setSubTab(next as SoulSubTab)}
        options={[
          { value: 'memory', label: t('settings.soul.tabMemory') },
          {
            value: 'skills',
            label: t('settings.soul.tabSkills'),
            accessory:
              skills.length > 0 ? <ArcBadge size="sm">{skills.length}</ArcBadge> : undefined,
          },
          {
            value: 'reminders',
            label: t('settings.soul.tabReminders'),
            accessory:
              reminders.length > 0 ? (
                <ArcBadge size="sm">{reminders.length}</ArcBadge>
              ) : undefined,
          },
        ]}
      />

      {subTab === 'memory' ? (
        <div className="hi0-pref-card">
          <ArcTextarea
            label="IDENTITY.md"
            rows={4}
            value={identity}
            onChange={(ev) => setIdentity(ev.target.value)}
          />

          <ArcTextarea
            label="MEMORY.md"
            rows={6}
            value={memory}
            onChange={(ev) => setMemory(ev.target.value)}
          />

          {memoryStatus ? (
            <ArcAlert
              tone={memoryStatus.ok ? 'success' : 'danger'}
              title={memoryStatus.message}
            />
          ) : null}

          <div className="hi0-settings__actions">
            <ArcButton
              size="sm"
              variant="primary"
              disabled={savingMemory}
              onClick={() => void handleSaveMemory()}
            >
              {savingMemory ? t('common.saving') : t('settings.soul.saveMemory')}
            </ArcButton>
          </div>
        </div>
      ) : null}

      {subTab === 'skills' ? (
        <div className="hi0-pref-card">
          <div className="hi0-pref-card__head">
            <h3 className="hi0-pref-card__title">{t('settings.soul.spaceSkillsTitle')}</h3>
            <ArcButton
              size="sm"
              variant="secondary"
              onClick={() => void openInFinder('.hi0/skills')}
            >
              <FolderOpen size={14} aria-hidden="true" />
              <span>{t('settings.soul.manageInFinder')}</span>
            </ArcButton>
          </div>

          {skills.length === 0 ? (
            <ArcEmptyState
              title={t('settings.soul.noSkillsTitle')}
              description={t('settings.soul.noSkillsDesc')}
              icon={<Layers size={22} />}
            />
          ) : (
            <ul className="hi0-soul-list">
              {skills.map((skill) => (
                <li key={skill.id} className="hi0-soul-skill">
                  <strong className="hi0-soul-skill__name">{skill.name}</strong>
                  {skill.description ? (
                    <span className="hi0-soul-skill__desc">{skill.description}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {subTab === 'reminders' ? (
        <div className="hi0-pref-card">
          <div className="hi0-pref-card__head">
            <h3 className="hi0-pref-card__title">{t('settings.soul.remindersTitle')}</h3>
          </div>

          {reminders.length === 0 ? (
            <ArcEmptyState
              title={t('settings.soul.noRemindersTitle')}
              description={t('settings.soul.noRemindersDesc')}
            />
          ) : (
            <ul className="hi0-soul-list">
              {reminders.map((item) => (
                <li key={item.id} className="hi0-soul-reminder">
                  <div className="hi0-soul-reminder__body">
                    <div className="hi0-soul-reminder__top">
                      <strong>{item.title}</strong>
                      <ArcBadge size="sm">{formatSchedule(item)}</ArcBadge>
                    </div>
                    <span className="hi0-soul-reminder__prompt">{item.prompt}</span>
                  </div>
                  <ArcButton
                    size="sm"
                    variant="ghost"
                    aria-label={t('settings.soul.deleteReminderAria', { title: item.title })}
                    onClick={() => void handleDeleteReminder(item.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </ArcButton>
                </li>
              ))}
            </ul>
          )}

          <form
            className="hi0-soul-reminder__form"
            onSubmit={(ev) => void handleAddReminder(ev)}
          >
            <div className="hi0-soul-reminder__row">
              <ArcInput
                label={t('settings.soul.fieldTitle')}
                placeholder={t('settings.soul.fieldTitlePlaceholder')}
                value={reminderTitle}
                onChange={(ev) => setReminderTitle(ev.target.value)}
              />
              <ArcInput
                label={t('settings.soul.fieldInterval')}
                type="number"
                min={1}
                step={1}
                value={reminderMinutes}
                onChange={(ev) => setReminderMinutes(ev.target.value)}
              />
            </div>
            <ArcInput
              label={t('settings.soul.fieldPrompt')}
              placeholder={t('settings.soul.fieldPromptPlaceholder')}
              value={reminderPrompt}
              onChange={(ev) => setReminderPrompt(ev.target.value)}
            />
            {reminderError ? <ArcAlert tone="danger" title={reminderError} /> : null}
            <div className="hi0-settings__actions">
              <ArcButton
                type="submit"
                size="sm"
                variant="primary"
                disabled={addingReminder || !reminderTitle.trim() || !reminderPrompt.trim()}
              >
                <Plus size={14} aria-hidden="true" />
                <span>
                  {addingReminder
                    ? t('settings.soul.addingReminder')
                    : t('settings.soul.addReminder')}
                </span>
              </ArcButton>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
