'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from '@/lib/i18n';
import { PrivacyEntry, PrivacyKey, PrivacyPreferences, PrivacyState } from '@/lib/privacy-preferences';

export default function PrivacyTab() {
  const { t } = useTranslation();
  const [state, setState] = useState<PrivacyState>({ status: 'loading', entries: null });
  const preferences = useRef<PrivacyPreferences | null>(null);

  useEffect(() => {
    const mine = new PrivacyPreferences((next) => { if (preferences.current === mine) setState(next); });
    preferences.current = mine;
    void mine.load();
    // Signing out, or in as somebody else, in another tab.
    const onStorage = () => { mine.check(); };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      preferences.current = null;
    };
  }, []);

  if (state.status === 'loading') return <p className="text-sm text-gray-500 py-8 text-center">{t.common.loading}</p>;

  if (state.status === 'ended') {
    return (
      <div role="alert" className="text-sm text-gray-600 py-8 text-center">
        <p className="mb-3">{t.privacy.sessionEnded}</p>
        <Link href="/login" className="text-indigo-600 font-medium">{t.privacy.signIn}</Link>
      </div>
    );
  }

  if (!state.entries) {
    return (
      <div role="alert" className="text-sm text-gray-600 py-8 text-center">
        <p className="mb-3">{t.privacy.loadFailed}</p>
        <button onClick={() => void preferences.current?.load()} className="text-indigo-600 font-medium">{t.privacy.retry}</button>
      </div>
    );
  }

  const entries = state.entries;
  const row = (key: PrivacyKey) => ({
    entry: entries[key],
    onToggle: () => void preferences.current?.choose(key, !(entries[key].wanted ?? entries[key].confirmed)),
  });

  // PRIV-03 (PO-PRIV-06): only switches that something enforces are shown. Reading progress, library and saved passages are
  // shown to nobody today, so their switches are hidden; their stored values stay as they are (nothing sends them). The
  // profile switch stays: club surfaces show members to each other, and that is corrected by enforcement, not by hiding.
  const socialItems: { key: PrivacyKey; label: string; desc: string }[] = [
    { key: 'shareProfile',         label: t.privacy.shareProfile,     desc: t.privacy.shareProfileDesc },
  ];

  return (
    <div className="space-y-1">
      <p className="text-sm text-gray-500 mb-5">{t.privacy.subtitle}</p>

      {socialItems.map(({ key, label, desc }) => (
        <ToggleRow
          key={key}
          label={label}
          desc={desc}
          {...row(key)}
        />
      ))}

      <div className="pt-5 mt-2 border-t">
        <ToggleRow
          label={t.privacy.insights}
          desc={t.privacy.insightsDesc}
          {...row('allowInsights')}
          accent="amber"
        />
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  desc: string;
  entry: PrivacyEntry;
  onToggle: () => void;
  accent?: 'indigo' | 'amber';
}

function ToggleRow({ label, desc, entry, onToggle, accent = 'indigo' }: ToggleRowProps) {
  const { t } = useTranslation();
  const activeColor = accent === 'amber' ? 'bg-amber-500' : 'bg-indigo-600';
  const ringColor   = accent === 'amber' ? 'focus:ring-amber-500' : 'focus:ring-indigo-500';
  const saving = entry.phase === 'saving';
  // While saving, the switch shows what was asked for, faded and named "saving". Otherwise only what the server confirmed.
  const checked = entry.wanted ?? entry.confirmed;
  const problem = entry.phase === 'rejected' ? t.privacy.notSaved(entry.confirmed)
    : entry.phase === 'unconfirmed' ? t.privacy.unconfirmed(entry.confirmed)
    : null;

  return (
    <div className="py-4 border-b last:border-0">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <p className="text-sm font-medium text-gray-800">{label}</p>
          <p className="text-xs text-gray-500 mt-0.5">{desc}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span role="status" className={saving ? 'text-xs text-gray-500' : 'text-xs text-emerald-600'}>
            {saving ? t.privacy.saving : entry.phase === 'saved' ? t.privacy.saved : ''}
          </span>
          <button
            role="switch"
            aria-checked={checked}
            aria-label={label}
            aria-busy={saving}
            onClick={onToggle}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 ${ringColor} focus:ring-offset-1 ${
              checked ? activeColor : 'bg-gray-200'
            } ${saving ? 'opacity-50' : ''}`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                checked ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>
      {problem && <p role="alert" className="text-xs text-red-600 mt-2">{problem}</p>}
    </div>
  );
}
