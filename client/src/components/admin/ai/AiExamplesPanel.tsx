'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';

interface Example { id: string; customer_text: string; reply_text: string; tags: string[]; active: boolean }

const input = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-nyvara-gold';

export default function AiExamplesPanel() {
  const [examples, setExamples] = useState<Example[]>([]);
  const [customer, setCustomer] = useState('');
  const [reply, setReply] = useState('');
  const [tags, setTags] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/ai/examples', { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) showAdminError(json.error ?? 'Exemples indisponibles.'); else setExamples(json.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const res = await fetch('/api/ai/examples', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer_text: customer, reply_text: reply, tags: tags.split(',').map(t => t.trim()).filter(Boolean) }) });
    const json = await res.json();
    if (!res.ok) { showAdminError(json.error ?? 'Ajout impossible.'); return; }
    setCustomer(''); setReply(''); setTags(''); load();
  };
  const toggle = async (e: Example) => {
    await fetch(`/api/ai/examples/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !e.active }) });
    load();
  };
  const remove = async (e: Example) => {
    if (!confirm('Supprimer cet exemple ?')) return;
    await fetch(`/api/ai/examples/${e.id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-900">Ajouter un exemple approuvé</h2>
        <p className="text-xs text-gray-500">L&apos;assistant imite le style de ces réponses. Les faits (prix, stock) viennent toujours de la base. N&apos;utilisez pas de vraies données clients.</p>
        <div><label className="mb-1 block text-xs font-medium text-gray-600">Message client</label>
          <textarea rows={2} className={input} value={customer} onChange={e => setCustomer(e.target.value)} placeholder="Slm, b9adeh hedhi?" /></div>
        <div><label className="mb-1 block text-xs font-medium text-gray-600">Réponse idéale</label>
          <textarea rows={3} className={input} value={reply} onChange={e => setReply(e.target.value)} placeholder="Ahla bik 👋 Soumha 59 DT, mawjouda b noir w marron. T7eb nab3athlek taswira?" /></div>
        <div><label className="mb-1 block text-xs font-medium text-gray-600">Tags (séparés par des virgules)</label>
          <input className={input} value={tags} onChange={e => setTags(e.target.value)} placeholder="prix, couleur" /></div>
        <button type="button" onClick={add} disabled={!customer.trim() || !reply.trim()} className="flex items-center gap-2 rounded-lg bg-nyvara-gold px-4 py-2 text-sm font-medium text-white disabled:opacity-40"><Plus size={15} /> Ajouter</button>
      </section>
      <section className="space-y-2">
        {examples.map(e => (
          <div key={e.id} className={`rounded-xl border bg-white p-4 shadow-sm ${e.active ? 'border-gray-200' : 'border-dashed border-gray-200 opacity-60'}`}>
            <div className="text-xs text-gray-400">Client</div>
            <div className="text-sm text-gray-800">{e.customer_text}</div>
            <div className="mt-2 text-xs text-gray-400">Assistant</div>
            <div className="text-sm text-gray-800">{e.reply_text}</div>
            <div className="mt-3 flex items-center justify-between">
              <div className="flex flex-wrap gap-1">{e.tags.map(t => <span key={t} className="rounded bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">{t}</span>)}</div>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={e.active} onChange={() => toggle(e)} /> actif</label>
                <button type="button" onClick={() => remove(e)} className="text-gray-400 hover:text-red-500"><Trash2 size={14} /></button>
              </div>
            </div>
          </div>
        ))}
        {!examples.length && <p className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-400">Aucun exemple pour le moment.</p>}
      </section>
    </div>
  );
}
