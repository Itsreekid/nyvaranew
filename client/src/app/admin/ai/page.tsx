'use client';

import { useEffect, useState } from 'react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';
import { FlaskConical, Settings2, MessageSquareQuote, Gauge, ShieldAlert, ShoppingBag, BookA, Plug, Inbox, Loader2 } from 'lucide-react';
import AiLab from '@/components/admin/ai/AiLab';
import AiConfigPanel from '@/components/admin/ai/AiConfigPanel';
import AiExamplesPanel from '@/components/admin/ai/AiExamplesPanel';
import AiUsagePanel from '@/components/admin/ai/AiUsagePanel';
import AiOrdersPanel from '@/components/admin/ai/AiOrdersPanel';
import AiVocabularyPanel from '@/components/admin/ai/AiVocabularyPanel';
import AiChannelsPanel from '@/components/admin/ai/AiChannelsPanel';
import AiInboxPanel from '@/components/admin/ai/AiInboxPanel';

type Tab = 'lab' | 'inbox' | 'channels' | 'orders' | 'vocabulary' | 'config' | 'examples' | 'usage';

const TABS: { id: Tab; label: string; icon: typeof FlaskConical }[] = [
  { id: 'lab', label: "Tester l'assistant", icon: FlaskConical },
  { id: 'inbox', label: 'Messages', icon: Inbox },
  { id: 'channels', label: 'Canaux (Meta)', icon: Plug },
  { id: 'orders', label: 'Commandes IA', icon: ShoppingBag },
  { id: 'vocabulary', label: 'Vocabulaire', icon: BookA },
  { id: 'config', label: 'Configuration IA', icon: Settings2 },
  { id: 'examples', label: 'Exemples approuvés', icon: MessageSquareQuote },
  { id: 'usage', label: 'Usage & index images', icon: Gauge },
];

/** Master switch: the AI answers customers automatically on the connected pages (Messenger / Instagram). */
function AutoReplySwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/ai/settings', { cache: 'no-store' }).then(r => r.json()).then(j => { if (alive) setOn(j.data?.assistant?.autoReply ?? true); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const toggle = async () => {
    if (on === null || saving) return;
    const next = !on;
    if (next && !confirm('Activer les réponses automatiques ? L’IA répondra aux clients sur les pages en mode « IA répond ».')) return;
    setSaving(true);
    const res = await fetch('/api/ai/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assistant: { autoReply: next } }) });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) { showAdminError(json.error ?? 'Changement impossible.'); return; }
    setOn(json.data.assistant.autoReply);
    showAdminSuccess(json.data.assistant.autoReply ? 'Réponses automatiques activées.' : 'Réponses automatiques désactivées : les messages sont seulement enregistrés.');
  };
  return (
    <button type="button" role="switch" aria-checked={!!on} onClick={toggle} disabled={on === null || saving}
      title={on ? 'L’IA répond automatiquement aux clients' : 'L’IA ne répond pas : messages enregistrés seulement'}
      className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 shadow-sm transition ${on ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-white'} disabled:opacity-60`}>
      <span className="text-left">
        <span className="block text-sm font-semibold text-gray-900">Réponses automatiques IA</span>
        <span className={`block text-xs ${on ? 'text-green-700' : 'text-gray-500'}`}>{on === null ? '…' : on ? 'Activées' : 'Désactivées'}</span>
      </span>
      <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${on ? 'bg-green-600' : 'bg-gray-300'}`}>
        {saving ? <Loader2 size={14} className="absolute left-1/2 -translate-x-1/2 animate-spin text-white" />
          : <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />}
      </span>
    </button>
  );
}

export default function AiSalesCenterPage() {
  const [tab, setTab] = useState<Tab>('lab');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">AI Sales Center</h1>
          <p className="text-sm text-gray-500">L&apos;assistant vendeur NYVARA : test, conversations Messenger/Instagram, commandes et réglages.</p>
        </div>
        <AutoReplySwitch />
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <ShieldAlert size={15} className="mt-0.5 shrink-0" />
        <span>
          API Gemini gratuite : Google peut utiliser les données envoyées. Conversations fictives et catalogue public uniquement.
          Téléphones, e-mails, adresses et noms sont masqués automatiquement avant tout envoi.
        </span>
      </div>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setTab(id)}
            className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors ${tab === id ? 'bg-nyvara-gold text-white shadow' : 'text-gray-600 hover:bg-gray-100'}`}>
            <Icon size={16} />{label}
          </button>
        ))}
      </div>

      {tab === 'lab' && <AiLab />}
      {tab === 'inbox' && <AiInboxPanel />}
      {tab === 'channels' && <AiChannelsPanel />}
      {tab === 'orders' && <AiOrdersPanel />}
      {tab === 'vocabulary' && <AiVocabularyPanel />}
      {tab === 'config' && <AiConfigPanel />}
      {tab === 'examples' && <AiExamplesPanel />}
      {tab === 'usage' && <AiUsagePanel />}
    </div>
  );
}
