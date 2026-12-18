'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Plus, Trash2, X } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';

type Kind = 'intent' | 'color' | 'category' | 'governorate' | 'product' | 'unclassified';
interface Term {
  id: string; term: string; kind: Kind; value: string | null; status: 'approved' | 'suggested' | 'rejected'; source: string;
  example: string | null; hint: { ai?: { intents?: string[]; colors?: string[]; category?: string | null } } | null; hits: number; product_title: string | null;
}

const KIND_LABEL: Record<Kind, string> = { intent: 'Intention', color: 'Couleur', category: 'Catégorie', governorate: 'Gouvernorat', product: 'Surnom de produit', unclassified: 'À classer' };
const OPTIONS: Record<Exclude<Kind, 'product' | 'unclassified'>, [string, string][]> = {
  intent: [['price', 'Prix'], ['availability', 'Disponibilité'], ['order', 'Commander'], ['delivery', 'Livraison'], ['image', 'Photo'],
    ['other_model', 'Autre modèle'], ['cheaper', 'Moins cher'], ['price_objection', 'Trop cher'], ['payment', 'Paiement'],
    ['specs', 'Caractéristiques'], ['human', 'Parler à un humain'], ['order_status', 'Suivi commande'], ['greeting', 'Salutation'],
    ['thanks', 'Remerciement'], ['yes', 'Oui'], ['no', 'Non']],
  color: [['noir', 'Noir'], ['blanc', 'Blanc'], ['marron', 'Marron'], ['beige', 'Beige'], ['dore', 'Doré'], ['argent', 'Argenté'], ['gris', 'Gris'],
    ['bleu', 'Bleu'], ['vert', 'Vert'], ['rouge', 'Rouge'], ['rose', 'Rose'], ['jaune', 'Jaune'], ['violet', 'Violet'], ['orange', 'Orange'],
    ['transparent', 'Transparent'], ['ecaille', 'Écaille'], ['multicolore', 'Multicolore']],
  category: [['sunglasses', 'Lunettes de soleil'], ['eyeglasses', 'Lunettes de vue'], ['watch', 'Montres'], ['cap', 'Casquettes'], ['wallet', 'Portefeuilles'],
    ['bag', 'Sacs'], ['bracelet', 'Bracelets'], ['belt', 'Ceintures'], ['jewelry', 'Bijoux'], ['clipon', 'Clip-on']],
  governorate: ['Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa', 'Jendouba', 'Kairouan', 'Kasserine', 'Kebili', 'Le Kef', 'Mahdia', 'Manouba',
    'Medenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid', 'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan'].map(g => [g, g]),
};
const input = 'rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-nyvara-gold';

function MeaningPicker({ kind, value, onKind, onValue }: { kind: Kind; value: string; onKind: (k: Kind) => void; onValue: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <select className={input} value={kind} onChange={e => { onKind(e.target.value as Kind); onValue(''); }}>
        {(['intent', 'color', 'category', 'governorate', 'product'] as Kind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        {kind === 'unclassified' && <option value="unclassified">À classer…</option>}
      </select>
      {kind === 'product'
        ? <input className={`${input} w-72`} placeholder="ID du produit (page Produits)" value={value} onChange={e => onValue(e.target.value.trim())} />
        : kind !== 'unclassified' && (
          <select className={input} value={value} onChange={e => onValue(e.target.value)}>
            <option value="">Signification…</option>
            {OPTIONS[kind].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        )}
    </div>
  );
}

export default function AiVocabularyPanel() {
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [reload, setReload] = useState(0);
  const [edits, setEdits] = useState<Record<string, { kind: Kind; value: string }>>({});
  const [draft, setDraft] = useState<{ term: string; kind: Kind; value: string }>({ term: '', kind: 'intent', value: '' });

  useEffect(() => {
    let alive = true;
    fetch('/api/ai/vocabulary', { cache: 'no-store' }).then(r => r.json()).then(json => {
      if (!alive) return;
      if (json.error) { showAdminError(json.error); setTerms([]); } else setTerms(json.data);
    });
    return () => { alive = false; };
  }, [reload]);

  const call = async (url: string, method: string, body?: unknown, ok?: string) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { showAdminError(json.error ?? 'Action impossible.'); return false; }
    if (ok) showAdminSuccess(ok);
    setReload(x => x + 1);
    return true;
  };

  const suggested = terms?.filter(t => t.status === 'suggested') ?? [];
  const approved = terms?.filter(t => t.status === 'approved') ?? [];
  const meaning = (t: Term) => t.kind === 'product' ? (t.product_title ?? t.value) : OPTIONS[t.kind as keyof typeof OPTIONS]?.find(([v]) => v === t.value)?.[1] ?? t.value;
  const aiGuess = (t: Term) => { const a = t.hint?.ai; if (!a) return null; return [...(a.intents ?? []), ...(a.colors ?? []), a.category].filter(Boolean).join(', ') || null; };

  if (!terms) return <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>;
  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-gray-500">
        Mots que l’assistant ne connaissait pas, vus dans les conversations. Rien n’est appris tout seul : vous validez la signification,
        puis l’intelligence locale comprend ce mot immédiatement, gratuitement et sans IA. Vous pouvez aussi apprendre un mot directement.
      </p>

      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Apprendre un mot</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${input} w-48`} placeholder="Mot ou expression (ex : 9addechlek)" value={draft.term} onChange={e => setDraft(d => ({ ...d, term: e.target.value }))} />
          <MeaningPicker kind={draft.kind} value={draft.value} onKind={k => setDraft(d => ({ ...d, kind: k }))} onValue={v => setDraft(d => ({ ...d, value: v }))} />
          <button type="button" disabled={!draft.term.trim() || !draft.value}
            onClick={async () => { if (await call('/api/ai/vocabulary', 'POST', draft, 'Mot appris.')) setDraft({ term: '', kind: draft.kind, value: '' }); }}
            className="flex items-center gap-1 rounded-lg bg-nyvara-gold px-4 py-2 text-sm font-medium text-white disabled:opacity-40"><Plus size={15} /> Ajouter</button>
        </div>
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Suggestions à valider ({suggested.length})</h2>
        {!suggested.length ? <p className="text-sm text-gray-400">Aucune suggestion pour le moment.</p> : (
          <ul className="divide-y divide-gray-100">
            {suggested.map(t => {
              const e = edits[t.id] ?? { kind: t.kind, value: t.value ?? '' };
              return (
                <li key={t.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="text-sm"><span className="font-semibold text-gray-900">« {t.term} »</span> <span className="text-xs text-gray-400">vu {t.hits}×</span>
                      {aiGuess(t) && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700">l’IA a compris : {aiGuess(t)}</span>}</div>
                    {t.example && <div className="truncate text-xs text-gray-500">« {t.example} »</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MeaningPicker kind={e.kind} value={e.value} onKind={k => setEdits(s => ({ ...s, [t.id]: { kind: k, value: '' } }))} onValue={v => setEdits(s => ({ ...s, [t.id]: { ...e, value: v } }))} />
                    <button type="button" disabled={e.kind === 'unclassified' || !e.value} onClick={() => call(`/api/ai/vocabulary/${t.id}`, 'PATCH', { status: 'approved', kind: e.kind, value: e.value }, 'Mot validé.')}
                      className="flex items-center gap-1 rounded-lg bg-nyvara-gold px-3 py-2 text-xs font-medium text-white disabled:opacity-40"><Check size={13} /> Valider</button>
                    <button type="button" onClick={() => call(`/api/ai/vocabulary/${t.id}`, 'PATCH', { status: 'rejected' })} className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-600"><X size={13} /> Ignorer</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Vocabulaire appris ({approved.length})</h2>
        {!approved.length ? <p className="text-sm text-gray-400">Aucun mot appris pour le moment.</p> : (
          <div className="flex flex-wrap gap-2">
            {approved.map(t => (
              <span key={t.id} className="group flex items-center gap-1.5 rounded-full border border-gray-200 py-1 pl-3 pr-1.5 text-xs">
                <span className="font-medium text-gray-900">{t.term}</span><span className="text-gray-400">→ {KIND_LABEL[t.kind]} : {meaning(t)}</span>
                <button type="button" aria-label="Supprimer" onClick={() => confirm(`Oublier « ${t.term} » ?`) && call(`/api/ai/vocabulary/${t.id}`, 'DELETE')} className="rounded-full p-0.5 text-gray-300 hover:text-red-500"><Trash2 size={12} /></button>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
