import { ShieldCheck, ShieldOff } from 'lucide-react';
import { useI18n } from '../i18n';
import { ArcBadge } from '../ui/arc';

export interface VaultSettingsSectionProps {
  firewallActive?: boolean;
  blockedCidrs?: readonly string[];
}

export function VaultSettingsSection({
  firewallActive,
  blockedCidrs,
}: VaultSettingsSectionProps) {
  const { t } = useI18n();
  const cidrs = Array.isArray(blockedCidrs) ? blockedCidrs : [];

  return (
    <div className="hi0-pref-stack">
      <div className="hi0-macset__group">
        <div className="hi0-macset__row">
          <span className="hi0-macset__row-title">{t('settings.security.outboundFirewall')}</span>
          <ArcBadge
            size="sm"
            tone={firewallActive ? 'success' : 'warning'}
            icon={
              firewallActive ? (
                <ShieldCheck size={13} aria-hidden="true" />
              ) : (
                <ShieldOff size={13} aria-hidden="true" />
              )
            }
          >
            {firewallActive
              ? cidrs.length > 0
                ? t('settings.security.firewallEnabledCidrs', { count: cidrs.length })
                : t('settings.security.firewallEnabled')
              : t('settings.security.firewallDisabled')}
          </ArcBadge>
        </div>

        {cidrs.length > 0 ? (
          <div
            className="hi0-macset__row"
            style={{ flexWrap: 'wrap', justifyContent: 'flex-start', gap: 6 }}
          >
            {cidrs.map((cidr) => (
              <ArcBadge key={cidr} size="sm" tone="neutral">
                <span className="hi0-macset__mono">{cidr}</span>
              </ArcBadge>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
