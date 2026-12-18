'use client';

import { useEffect, useState } from 'react';
import { Bot, Camera, Hand, MessageCircle, Loader2, RefreshCw, Send } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';

interface Conv { id: string; external_user_id: string; ai_paused_until: string | null; last_message_at: string; unread: number; platform: string; account_name: string | null; mode: string; last_text: string | null }
interface Msg { id: number; direction: 'in' | 'out'; author: 'customer' | 'ai' | 'human'; text: string; attachments: { type: string; url: string }[] | null;
  cards: { title: string; price: number; image: string | null; url: string }[] | null; status: string; error: string | null; created_at: string }

const paused = (c: Conv) => !!c.ai_paused_until && new Date(c.ai_paused_until) > new Date();

export default function AiInboxPanel() {
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => fetch('/api/ai/inbox', { cache: 'no-store' }).then(r => r.json()).then(json => {
      if (!alive) return;
      if (json.error) { showAdminError(json.error); setConvs([]); } else setConvs(json.data);
    });
    load();
    const t = setInterval(load, 15_000);
    return () => { alive = false; clearInterval(t); };
  }, [reload]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = () => fetch(`/api/ai/inbox/${active}`, { cache: 'no-store' }).then(r => r.json()).then(json => { if (alive && !json.error) setMsgs(json.data); });
    load();
    const t = setInterval(load, 8_000);
    return () => { alive = false; clearInterval(t); };
  }, [active, reload]);

  const conv = convs?.find(c => c.id === active) ?? null;
  const togglePause = async () => {
    if (!conv) return;
    await fetch(`/api/ai/inbox/${conv.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aiPaused: !paused(conv) }) });
    setReload(x => x + 1);
  };
  const send = async () => {
    if (!conv || !draft.trim()) return;
    setSending(true);
    const res = await fetch(`/api/ai/inbox/${conv.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: draft }) });
    const json = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) { showAdminError(json.error ?? 'Envoi impossible.'); return; }
    setDraft(''); setReload(x => x + 1);
  };

  if (!convs) return <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm xl:h-[calc(100vh-230px)] xl:overflow-y-auto">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-gray-900">Conversations clients</h2>
          <button type="button" onClick={() => setReload(x => x + 1)} aria-label="Actualiser" className="rounded p-1 text-gray-400 hover:text-nyvara-gold"><RefreshCw size={14} /></button>
        </div>
        {!convs.length && <p className="px-2 py-8 text-center text-sm text-gray-400">Aucun message pour l’instant. Connectez une page dans « Canaux ».</p>}
        <ul className="space-y-1">
          {convs.map(c => (
            <li key={c.id}>
              <button type="button" onClick={() => setActive(c.id)} className={`w-full rounded-lg px-2 py-2 text-left text-sm ${c.id === active ? 'bg-nyvara-gold/10' : 'hover:bg-gray-50'}`}>
                <div className="flex items-center gap-2">
                  {c.platform === 'instagram' ? <Camera size={14} className="text-pink-600" /> : <MessageCircle size={14} className="text-[#1877F2]" />}
                  <span className="truncate font-medium text-gray-900">Client {c.external_user_id.slice(-6)}</span>
                  {paused(c) && <span className="rounded bg-amber-50 px-1.5 text-[10px] text-amber-700">humain</span>}
                  {c.unread > 0 && <span className="ml-auto rounded-full bg-nyvara-gold px-1.5 text-[10px] text-white">{c.unread}</span>}
                </div>
                <div className="truncate text-xs text-gray-500">{c.last_text || '…'}</div>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="flex h-[calc(100vh-190px)] min-h-[520px] min-w-0 flex-col rounded-xl border border-gray-200 bg-white shadow-sm xl:h-[calc(100vh-230px)]">
        {!conv ? <p className="m-auto text-sm text-gray-400">Choisissez une conversation.</p> : <>
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-2.5">
            <div className="min-w-0 text-sm font-semibold text-gray-800">Client {conv.external_user_id.slice(-6)} · {conv.account_name}</div>
            <button type="button" onClick={togglePause}
              className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${paused(conv) ? 'bg-green-600 text-white' : 'border border-gray-200 text-gray-700'}`}>
              {paused(conv) ? <><Bot size={14} /> Rendre à l’IA</> : <><Hand size={14} /> Reprendre la main</>}
            </button>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto bg-gray-50/60 px-4 py-4">
            {msgs.map(m => (
              <div key={m.id} className={`flex ${m.direction === 'in' ? 'justify-start' : 'justify-end'}`}>
                <div className="max-w-[min(85%,560px)]">
                  {m.attachments?.filter(a => a.type === 'image').map(a => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={a.url} src={a.url} alt="Image du client" className="mb-1 max-h-56 rounded-lg border" />
                  ))}
                  {m.text && m.text !== '[image]' && (
                    <div className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm ${m.direction === 'in' ? 'border border-gray-200 bg-white text-gray-800'
                      : m.author === 'human' ? 'bg-nyvara-charcoal text-white' : 'bg-nyvara-gold/15 text-gray-900'}`}>{m.text}</div>
                  )}
                  {m.cards?.length ? <div className="mt-1 text-xs text-gray-500">{m.cards.length} carte(s) produit : {m.cards.map(c => c.title).join(', ')}</div> : null}
                  <div className={`mt-0.5 text-[10px] ${m.status === 'failed' ? 'text-red-600' : 'text-gray-400'} ${m.direction === 'out' ? 'text-right' : ''}`}>
                    {m.direction === 'out' ? (m.author === 'ai' ? 'IA' : 'Équipe') : 'Client'} · {new Date(m.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                    {m.status === 'failed' ? ` · échec : ${m.error}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2 border-t border-gray-100 p-3">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={1} placeholder="Répondre en tant qu’équipe NYVARA (l’IA se met en pause pour ce client)…"
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="max-h-32 min-h-[44px] flex-1 resize-y rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-nyvara-gold" />
            <button type="button" onClick={send} disabled={sending || !draft.trim()} aria-label="Envoyer"
              className="rounded-lg bg-nyvara-gold px-4 py-2.5 text-white disabled:opacity-40">{sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button>
          </div>
        </>}
      </section>
    </div>
  );
}
