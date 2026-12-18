'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';

interface DraftItem { product_id: string; title: string; color_name: string | null; quantity: number; total: number }
interface Draft {
  id: string; source: string; conversation_id: string | null; items: DraftItem[]; customer_name: string; phone: string;
  city: string; address: string; total_price: string; status: 'pending' | 'created' | 'rejected' | 'failed';
  order_id: string | null; error: string | null; created_at: string;
}

const STATUS: Record<Draft['status'], [string, string]> = {
  pending: ['À valider', 'bg-amber-50 text-amber-700'], created: ['Commande créée', 'bg-green-50 text-green-700'],
  rejected: ['Rejetée', 'bg-gray-100 text-gray-500'], failed: ['Échec', 'bg-red-50 text-red-600'],
};
const fmt = (n: number | string) => `${Number(n).toFixed(3).replace(/\.?0+$/, '')} DT`;

export default function AiOrdersPanel() {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [filter, setFilter] = useState<'' | Draft['status']>('pending');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/ai/order-drafts${filter ? `?status=${filter}` : ''}`, { cache: 'no-store' }).then(r => r.json()).then(json => {
      if (!alive) return;
      if (json.error) { showAdminError(json.error); setDrafts([]); } else setDrafts(json.data);
    });
    return () => { alive = false; };
  }, [filter, reload]);

  const act = async (id: string, action: 'create' | 'reject') => {
    if (action === 'reject' && !confirm('Rejeter cette commande prise par l’assistant ?')) return;
    setBusy(id);
    const res = await fetch(`/api/ai/order-drafts/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    const json = await res.json();
    setBusy(null);
    if (!res.ok) showAdminError(json.error ?? 'Action impossible.');
    else showAdminSuccess(action === 'create' ? 'Commande créée (prix et stock vérifiés).' : 'Commande rejetée.');
    setReload(x => x + 1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-gray-500">
          Commandes prises par l’assistant dans une conversation. En mode « brouillon », vérifiez puis cliquez « Créer la commande » :
          elle est créée avec les mêmes règles que le site (prix, couleur, stock) et apparaît dans Commandes.
        </p>
        <div className="flex items-center gap-2">
          <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)} className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
            <option value="pending">À valider</option><option value="created">Créées</option><option value="failed">Échecs</option>
            <option value="rejected">Rejetées</option><option value="">Toutes</option>
          </select>
          <button type="button" onClick={() => setReload(x => x + 1)} className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:text-nyvara-gold" aria-label="Actualiser"><RefreshCw size={16} /></button>
        </div>
      </div>

      {!drafts ? <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>
        : !drafts.length ? <div className="rounded-xl border border-dashed border-gray-200 py-14 text-center text-sm text-gray-400">Aucune commande ici.</div>
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {drafts.map(d => (
              <div key={d.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">{d.customer_name}</div>
                    <div className="text-xs text-gray-500">{d.phone} · {d.city}, {d.address}</div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span>
                </div>
                <ul className="mt-3 space-y-1 text-sm">
                  {d.items.map((i, k) => (
                    <li key={k} className="flex justify-between gap-2"><span className="truncate">{i.title}{i.color_name ? ` · ${i.color_name}` : ''} × {i.quantity}</span><span className="shrink-0 font-medium">{fmt(i.total)}</span></li>
                  ))}
                </ul>
                <div className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-sm"><span className="text-gray-500">Total (au moment de la conversation)</span><span className="font-semibold">{fmt(d.total_price)}</span></div>
                {d.error && <div className="mt-2 rounded bg-red-50 p-2 text-xs text-red-600">{d.error}</div>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
                  <span>Réf. {d.id.replace(/-/g, '').slice(0, 6).toUpperCase()} · {new Date(d.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {d.source === 'lab' ? 'AI Lab' : d.source}</span>
                  <div className="flex gap-2">
                    {(d.status === 'pending' || d.status === 'failed') && <>
                      <button type="button" disabled={busy === d.id} onClick={() => act(d.id, 'reject')} className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-gray-600 hover:bg-gray-50"><X size={13} /> Rejeter</button>
                      <button type="button" disabled={busy === d.id} onClick={() => act(d.id, 'create')} className="flex items-center gap-1 rounded-lg bg-nyvara-gold px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:opacity-50">
                        {busy === d.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Créer la commande</button>
                    </>}
                    {d.order_id && <a href="/admin/orders" className="flex items-center gap-1 text-nyvara-gold hover:underline">Voir dans Commandes <ExternalLink size={11} /></a>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
