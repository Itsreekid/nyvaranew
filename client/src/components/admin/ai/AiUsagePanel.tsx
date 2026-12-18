'use client';

import { useCallback, useEffect, useState } from 'react';
import { Images, Loader2, RefreshCw } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';

interface Usage {
  totals: { calls_today: number; tokens_today: number; est_cost_month_micros: string | number; calls_month: number; quota_errors_today: number; errors_today: number; limited_today: number; avg_latency_ms_7d: number | null };
  byPurpose: { purpose: string; calls: number; input_tokens: number; output_tokens: number }[];
  recentErrors: { created_at: string; purpose: string; model: string; status: string; error_kind: string | null }[];
  quota: { minute: number; day: number; allowed: boolean; reason: string | null; quotaBlockedUntil: string | null };
  limits: { requestsPerMinute: number; requestsPerDay: number };
  pricing: { label: string };
}
interface IndexStatus { indexed: number; failed: number; products: number; last: string | null }

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><div className="text-xs text-gray-500">{label}</div><div className="mt-1 text-xl font-semibold text-gray-900">{value}</div>{sub && <div className="text-[11px] text-gray-400">{sub}</div>}</div>;
}

export default function AiUsagePanel() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [index, setIndex] = useState<IndexStatus | null>(null);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    const [u, i] = await Promise.all([fetch('/api/ai/usage', { cache: 'no-store' }), fetch('/api/ai/vision-index', { cache: 'no-store' })]);
    const uj = await u.json(), ij = await i.json();
    if (u.ok) setUsage(uj.data); else showAdminError(uj.error ?? 'Usage indisponible.');
    if (i.ok) setIndex(ij.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  const sync = async () => {
    setSyncing(true);
    const res = await fetch('/api/ai/vision-index', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ retryFailed: true }) });
    const json = await res.json();
    setSyncing(false);
    if (!res.ok) { showAdminError(json.error ?? 'Synchronisation impossible.'); return; }
    showAdminSuccess(`Index : +${json.data.added} · −${json.data.removed} · ${json.data.failed} échec(s)${json.data.pending ? ` · ${json.data.pending} restant(s)` : ''}`);
    load();
  };

  if (!usage) return <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>;
  const t = usage.totals;
  return (
    <div className="space-y-5">
      <div className={`rounded-xl border px-4 py-3 text-sm ${usage.quota.allowed ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
        {usage.quota.allowed
          ? `Quota OK : ${usage.quota.minute}/${usage.limits.requestsPerMinute} requêtes cette minute · ${usage.quota.day}/${usage.limits.requestsPerDay} aujourd'hui (UTC).`
          : `Appels IA suspendus (${usage.quota.reason}). L'assistant répond avec les brouillons vérifiés.${usage.quota.quotaBlockedUntil ? ` Reprise vers ${new Date(usage.quota.quotaBlockedUntil).toLocaleTimeString('fr-FR')}.` : ''}`}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Requêtes API aujourd'hui" value={t.calls_today} sub={`${t.limited_today} bloquée(s) par la limite locale`} />
        <Stat label="Tokens aujourd'hui" value={t.tokens_today.toLocaleString('fr-FR')} />
        <Stat label="Latence moyenne (7 j)" value={t.avg_latency_ms_7d ? `${t.avg_latency_ms_7d} ms` : '—'} />
        <Stat label="Coût estimé ce mois (si payant)" value={`$${(Number(t.est_cost_month_micros) / 1e6).toFixed(4)}`} sub={`${usage.pricing.label} · coût réel : 0 $ (offre gratuite)`} />
        <Stat label="Erreurs aujourd'hui" value={t.errors_today} />
        <Stat label="Quota épuisé (aujourd'hui)" value={t.quota_errors_today} />
        <Stat label="Requêtes ce mois" value={t.calls_month} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Par usage (ce mois)</h2>
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="pb-2">Usage</th><th>Requêtes</th><th>Tokens in</th><th>Tokens out</th></tr></thead>
            <tbody>{usage.byPurpose.map(p => <tr key={p.purpose} className="border-t border-gray-100"><td className="py-1.5">{p.purpose}</td><td>{p.calls}</td><td>{p.input_tokens}</td><td>{p.output_tokens}</td></tr>)}</tbody></table>
          <h2 className="mb-2 mt-5 text-sm font-semibold text-gray-900">Erreurs récentes</h2>
          <ul className="space-y-1 text-xs text-gray-600">{usage.recentErrors.map((e, i) => <li key={i}>{new Date(e.created_at).toLocaleString('fr-FR')} · {e.purpose} · {e.model} · {e.status} · {e.error_kind}</li>)}
            {!usage.recentErrors.length && <li className="text-gray-400">Aucune erreur.</li>}</ul>
        </section>
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Images size={16} className="text-nyvara-gold" /> Index des images du catalogue</h2>
          <p className="text-xs text-gray-500">Empreintes visuelles locales (gratuites) de chaque photo produit et couleur. Mise à jour automatique à chaque reconnaissance. La synchronisation complète traite tout le catalogue.</p>
          {index && <div className="grid grid-cols-3 gap-3 text-center">
            <div><div className="text-xl font-semibold">{index.indexed}</div><div className="text-[11px] text-gray-500">images</div></div>
            <div><div className="text-xl font-semibold">{index.products}</div><div className="text-[11px] text-gray-500">produits</div></div>
            <div><div className="text-xl font-semibold">{index.failed}</div><div className="text-[11px] text-gray-500">échecs</div></div></div>}
          {index?.last && <div className="text-xs text-gray-400">Dernière indexation : {new Date(index.last).toLocaleString('fr-FR')}</div>}
          <button type="button" onClick={sync} disabled={syncing} className="flex items-center gap-2 rounded-lg bg-nyvara-charcoal px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {syncing ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Synchroniser maintenant
          </button>
        </section>
      </div>
    </div>
  );
}
