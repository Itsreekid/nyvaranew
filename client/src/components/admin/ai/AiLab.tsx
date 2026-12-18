'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bug, ChevronDown, ExternalLink, ImagePlus, Loader2, MessageCircle, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen,
  Plus, RotateCcw, Send, Trash2, X, ZoomIn,
} from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';

// ── Types mirrored from the server (structured diagnostics only) ───────────
interface Card {
  productId: string; title: string; price: number; originalPrice: number | null; discountPercent: number | null;
  available: boolean; colorId: string | null; colorName: string | null; availableColors: string[]; image: string | null; url: string;
}
interface CallLog { purpose: string; model: string; status: string; latencyMs: number; inputTokens: number; outputTokens: number; error?: string }
interface Diagnostics {
  mode?: 'local' | 'hybrid' | 'enhanced'; replyDecision?: string; deliveryDelaysMs?: number[];
  understanding?: { used: boolean; reason: string | null; accepted: boolean; result: unknown };
  intent: string; productId: string | null; colorId: string | null; colorName: string | null;
  signals: { intents: string[]; colors: string[]; quantity: number | null; governorate: string | null; language: string; categoryHints: string[] };
  candidates: { productId: string; title: string; confidence?: number }[];
  recognition: null | { status: string; confidence: number | null; cache: string; steps: string[]; indexSize: number; localTop: { productId: string; colorId: string | null; d256: number; color: number }[]; aiCalls: number };
  verified: { price: number | null; originalPrice: number | null; available: boolean | null; colorStatus: string | null; stock: number | null; unlimitedStock: boolean | null; quote: { quantity: number; unitPrice: number; total: number; breakApplied: boolean } | null };
  tools: string[]; context: { recentMessages: number; summary: string; olderMessages: string[]; factsProductIds: string[] };
  planNotes: string[]; draftReply: string; replySource: 'model' | 'draft'; fallbackReason: string | null; validationProblems: string[];
  calls: CallLog[]; apiRequests: number; tokens: { input: number; output: number; total: number }; estimatedCostUsd: number; latencyMs: number; errors: string[];
}
interface Message { id: number; role: 'user' | 'assistant'; text: string; attachmentId: string | null; cards: Card[]; images: string[]; diagnostics: Diagnostics | null; createdAt: string; pending?: boolean }
interface Conversation { id: string; title: string; updated_at: string; message_count?: number }

const rid = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
const dt = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(3).replace(/0+$/, '')} DT`;
const MODE_LABEL: Record<string, string> = { local: 'Local', hybrid: 'Hybride', enhanced: 'IA renforcée' };

export default function AiLab() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedDiag, setSelectedDiag] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<string[]>([]);
  const [showList, setShowList] = useState(true);
  const [showDiag, setShowDiag] = useState(true);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Small screens start with both side panels closed (more room for the conversation).
  useEffect(() => {
    if (window.matchMedia('(max-width: 1279px)').matches) { setShowList(false); setShowDiag(false); }
  }, []);

  const loadConversations = useCallback(async () => {
    const res = await fetch('/api/ai/lab/conversations', { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) { showAdminError(json.error ?? 'AI Lab indisponible.'); return []; }
    setConversations(json.data);
    return json.data as Conversation[];
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    const res = await fetch(`/api/ai/lab/conversations/${id}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) { showAdminError(json.error ?? 'Conversation introuvable.'); return; }
    setMessages(json.data.messages);
    const lastAssistant = [...json.data.messages].reverse().find((m: Message) => m.role === 'assistant');
    setSelectedDiag(lastAssistant?.id ?? null);
    if (window.matchMedia('(max-width: 1279px)').matches) setShowList(false);
  }, []);

  useEffect(() => {
    loadConversations().then(list => { if (list[0]) openConversation(list[0].id); });
  }, [loadConversations, openConversation]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages]);
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setLightbox(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const newConversation = async () => {
    const res = await fetch('/api/ai/lab/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const json = await res.json();
    if (!res.ok) { showAdminError(json.error ?? 'Création impossible.'); return; }
    await loadConversations();
    setMessages([]); setSelectedDiag(null); setActiveId(json.data.id);
  };

  const resetConversation = async () => {
    if (!activeId || !confirm('Effacer tous les messages et la mémoire de cette conversation de test ?')) return;
    await fetch(`/api/ai/lab/conversations/${activeId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true }) });
    setMessages([]); setSelectedDiag(null); loadConversations();
  };

  const deleteConversation = async (id: string) => {
    if (!confirm('Supprimer cette conversation de test ?')) return;
    await fetch(`/api/ai/lab/conversations/${id}`, { method: 'DELETE' });
    const list = await loadConversations();
    if (id === activeId) { if (list[0]) openConversation(list[0].id); else { setActiveId(null); setMessages([]); } }
  };

  const send = useCallback(async (texts: string[], file: File | null) => {
    if (!activeId || (!texts.length && !file)) return;
    setBusy(true);
    const requestId = rid();
    const sentAt = Date.now();
    const tempId = -sentAt;
    setMessages(m => [...m, { id: tempId, role: 'user', text: texts.join('\n'), attachmentId: null, cards: [], images: [], diagnostics: null, createdAt: new Date().toISOString(), pending: true }]);
    const form = new FormData();
    texts.forEach(t => form.append('texts', t));
    if (file) form.append('image', file);
    form.append('requestId', requestId);
    try {
      let res = await fetch(`/api/ai/lab/conversations/${activeId}/messages`, { method: 'POST', body: form });
      // Network blip → safe retry with the SAME requestId (server deduplicates).
      if (res.status >= 502) res = await fetch(`/api/ai/lab/conversations/${activeId}/messages`, { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `Erreur ${res.status}`);
      // Human-like delivery: "typing…", then each message after its delay (as the customer would see it).
      const assistant: Message = json.data.assistant;
      const parts = assistant.text.split(/\n{2,}/).filter(Boolean);
      const delays: number[] = json.data.duplicate ? [] : assistant.diagnostics?.deliveryDelaysMs ?? [];
      const typing = (id: number): Message => ({ id, role: 'assistant', text: '', attachmentId: null, cards: [], images: [], diagnostics: null, createdAt: new Date().toISOString(), pending: true });
      const wait = (ms: number) => new Promise(r => setTimeout(r, Math.max(0, ms)));
      const typingId = tempId - 1;
      setMessages(m => [...m.filter(x => x.id !== tempId), json.data.user, typing(typingId)]);
      for (let i = 0; i < parts.length; i++) {
        await wait((delays[i] ?? 0) - (i === 0 ? Date.now() - sentAt : 0));
        const last = i === parts.length - 1;
        const shown: Message = { ...assistant, text: parts.slice(0, i + 1).join('\n\n'), cards: last ? assistant.cards : [], images: last ? assistant.images : [] };
        setMessages(m => [...m.filter(x => x.id !== typingId && x.id !== assistant.id), shown, ...(last ? [] : [typing(typingId)])]);
      }
      if (!parts.length) setMessages(m => [...m.filter(x => x.id !== typingId), assistant]);
      setSelectedDiag(assistant.id);
      loadConversations();
    } catch (error) {
      setMessages(m => m.filter(x => x.id !== tempId && x.id !== tempId - 1));
      showAdminError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }, [activeId, loadConversations]);

  // Message grouping: messages typed while a reply is pending are sent together.
  useEffect(() => {
    if (!busy && queue.length) {
      const grouped = queue;
      setQueue([]);
      send(grouped, null);
    }
  }, [busy, queue, send]);

  const submit = () => {
    const text = draft.trim();
    if (!text && !image) return;
    if (busy) {
      if (text) setQueue(q => [...q, text]);
      setDraft('');
      return;
    }
    const file = image;
    setDraft(''); setImage(null);
    if (fileRef.current) fileRef.current.value = '';
    send(text ? [text] : [], file);
  };

  const diag = useMemo(() => messages.find(m => m.id === selectedDiag)?.diagnostics ?? null, [messages, selectedDiag]);
  const lastMode = useMemo(() => [...messages].reverse().find(m => m.diagnostics?.mode)?.diagnostics?.mode ?? null, [messages]);
  const imagePreview = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);
  const activeTitle = conversations.find(c => c.id === activeId)?.title ?? 'Conversation de test';

  // Literal class names (Tailwind only generates classes it can see in the source).
  const cols = showList && showDiag ? 'xl:grid-cols-[240px_minmax(0,1fr)_340px]'
    : showList ? 'xl:grid-cols-[240px_minmax(0,1fr)]'
    : showDiag ? 'xl:grid-cols-[minmax(0,1fr)_340px]' : 'xl:grid-cols-1';

  return (
    <div className={`grid min-w-0 grid-cols-1 gap-4 ${cols}`}>
      {/* Conversations */}
      {showList && (
        <aside className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm xl:h-[calc(100vh-230px)] xl:min-h-[560px] xl:overflow-y-auto">
          <div className="mb-3 flex items-center gap-2">
            <button type="button" onClick={newConversation}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-nyvara-charcoal px-3 py-2 text-sm font-medium text-white hover:bg-black">
              <Plus size={16} /> Nouvelle conversation
            </button>
            <button type="button" onClick={() => setShowList(false)} aria-label="Masquer les conversations" title="Masquer"
              className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><PanelLeftClose size={16} /></button>
          </div>
          <ul className="max-h-64 space-y-1 overflow-y-auto xl:max-h-none">
            {conversations.map(c => (
              <li key={c.id} className={`group flex items-center gap-2 rounded-lg px-2 py-2 text-sm ${c.id === activeId ? 'bg-nyvara-gold/10 text-gray-900' : 'text-gray-600 hover:bg-gray-50'}`}>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openConversation(c.id)}>
                  <div className="truncate font-medium">{c.title}</div>
                  <div className="text-xs text-gray-400">{new Date(c.updated_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {c.message_count ?? 0} msg</div>
                </button>
                <button type="button" aria-label="Supprimer" onClick={() => deleteConversation(c.id)} className="rounded p-1 text-gray-300 hover:text-red-500 xl:opacity-0 xl:group-hover:opacity-100"><Trash2 size={14} /></button>
              </li>
            ))}
            {!conversations.length && <li className="px-2 py-6 text-center text-xs text-gray-400">Aucune conversation de test.</li>}
          </ul>
        </aside>
      )}

      {/* Chat */}
      <section className="flex h-[calc(100vh-190px)] min-h-[560px] min-w-0 flex-col rounded-xl border border-gray-200 bg-white shadow-sm xl:h-[calc(100vh-230px)]">
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            {!showList && (
              <button type="button" onClick={() => setShowList(true)} aria-label="Afficher les conversations" title="Conversations"
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><PanelLeftOpen size={16} /></button>
            )}
            <MessageCircle size={16} className="shrink-0 text-nyvara-gold" />
            <span className="truncate text-sm font-semibold text-gray-800">{activeTitle}</span>
            {lastMode && <span className="hidden shrink-0 rounded-full bg-nyvara-gold/10 px-2 py-0.5 text-[11px] font-medium text-nyvara-gold sm:inline">{MODE_LABEL[lastMode]}</span>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={resetConversation} disabled={!activeId} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100 disabled:opacity-40"><RotateCcw size={14} /><span className="hidden sm:inline">Réinitialiser</span></button>
            <button type="button" onClick={() => setShowDiag(v => !v)} aria-label="Diagnostics" title={showDiag ? 'Masquer les diagnostics' : 'Afficher les diagnostics'}
              className={`rounded-lg p-2 hover:bg-gray-100 ${showDiag ? 'text-nyvara-gold' : 'text-gray-500'}`}>{showDiag ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}</button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-gray-50/60 px-3 py-4 sm:px-5">
          {!activeId && <p className="py-16 text-center text-sm text-gray-400">Créez une conversation pour tester l&apos;assistant.</p>}
          {activeId && !messages.length && (
            <div className="mx-auto max-w-md py-12 text-center text-sm text-gray-400">
              Écrivez comme un client : « Slm bellehi soum? », « Fama menha noire? », « b9adeh X w Y? », ou envoyez une capture d&apos;écran du site.
            </div>
          )}
          {messages.map(m => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`flex w-full max-w-[min(88%,620px)] flex-col gap-2 ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                {m.attachmentId && (
                  <button type="button" onClick={() => setLightbox(`/api/ai/lab/attachments/${m.attachmentId}`)} className="group relative" title="Agrandir">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/ai/lab/attachments/${m.attachmentId}`} alt="Image envoyée" className="max-h-72 max-w-full rounded-xl border border-gray-200 object-contain" />
                    <ZoomIn size={16} className="absolute right-2 top-2 rounded bg-black/50 p-0.5 text-white opacity-0 group-hover:opacity-100" />
                  </button>
                )}
                {(m.text || m.pending) && (m.role === 'assistant' ? m.text.split(/\n{2,}/) : [m.text]).map((part, k) => (
                  // An assistant reply with a blank line is sent as separate messages (like on Messenger).
                  <button key={k} type="button" onClick={() => { if (m.role === 'assistant') { setSelectedDiag(m.id); setShowDiag(true); } }}
                    className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed ${m.role === 'user'
                      ? 'rounded-br-sm bg-nyvara-charcoal text-white'
                      : `rounded-bl-sm border bg-white text-gray-800 ${selectedDiag === m.id ? 'border-nyvara-gold ring-1 ring-nyvara-gold/40' : 'border-gray-200'}`}`}>
                    {part || '…'}
                    {m.pending && <Loader2 size={12} className="ml-2 inline animate-spin opacity-60" />}
                  </button>
                ))}
                {m.images?.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.images.map(src => (
                      <button key={src} type="button" onClick={() => setLightbox(src)} title="Agrandir" className="group relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt="Photo produit vérifiée" className="h-40 w-40 rounded-xl border border-gray-200 bg-white object-contain sm:h-48 sm:w-48" />
                        <ZoomIn size={16} className="absolute right-2 top-2 rounded bg-black/50 p-0.5 text-white opacity-0 group-hover:opacity-100" />
                      </button>
                    ))}
                  </div>
                )}
                {m.cards?.length > 0 && (
                  // Columns follow the chat width (not the screen): 2 cards side by side only when each gets ≥ 260 px.
                  <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-2">
                    {m.cards.map(c => <ProductCard key={c.productId + (c.colorId ?? '')} c={c} onZoom={setLightbox} />)}
                  </div>
                )}
                {m.role === 'assistant' && m.diagnostics && (
                  <button type="button" onClick={() => { setSelectedDiag(m.id); setShowDiag(true); }} className="text-[11px] text-gray-400 hover:text-nyvara-gold">
                    {m.diagnostics.replySource === 'model' ? 'IA (validée)' : 'Réponse vérifiée locale'} · {m.diagnostics.latencyMs} ms · {m.diagnostics.apiRequests} requête(s) API
                  </button>
                )}
              </div>
            </div>
          ))}
          {queue.length > 0 && <div className="text-right text-xs text-gray-400">{queue.length} message(s) en attente, envoyés ensemble après la réponse…</div>}
          <div ref={endRef} />
        </div>

        <div className="border-t border-gray-100 p-3">
          {imagePreview && (
            <div className="mb-2 flex items-center gap-2">
              <button type="button" onClick={() => setLightbox(imagePreview)} title="Agrandir">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imagePreview} alt="Aperçu" className="h-20 w-20 rounded-lg border object-cover" />
              </button>
              <span className="truncate text-xs text-gray-500">{image?.name}</span>
              <button type="button" onClick={() => { setImage(null); if (fileRef.current) fileRef.current.value = ''; }} className="rounded p-1 text-gray-400 hover:text-red-500" aria-label="Retirer l'image"><X size={16} /></button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => setImage(e.target.files?.[0] ?? null)} />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!activeId} title="Image ou capture d'écran" aria-label="Ajouter une image"
              className="rounded-lg border border-gray-200 p-2.5 text-gray-500 hover:border-nyvara-gold hover:text-nyvara-gold disabled:opacity-40"><ImagePlus size={18} /></button>
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={1} disabled={!activeId}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
              onPaste={e => { const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); setImage(f); } }}
              placeholder={busy ? 'Écrivez la suite (envoyée avec le prochain tour)…' : 'Message client… (Entrée pour envoyer, collez une capture avec Ctrl+V)'}
              className="max-h-40 min-h-[44px] flex-1 resize-y rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-nyvara-gold" />
            <button type="button" onClick={submit} disabled={!activeId || (!draft.trim() && !image)} aria-label="Envoyer"
              className="flex items-center gap-1 rounded-lg bg-nyvara-gold px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            </button>
          </div>
        </div>
      </section>

      {/* Diagnostics */}
      {showDiag && (
        <aside className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 text-xs shadow-sm xl:h-[calc(100vh-230px)] xl:min-h-[560px] xl:overflow-y-auto">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800"><Bug size={15} className="text-nyvara-gold" /> Diagnostics</h3>
            <button type="button" onClick={() => setShowDiag(false)} aria-label="Masquer les diagnostics" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X size={15} /></button>
          </div>
          {!diag ? <p className="text-gray-400">Sélectionnez une réponse de l&apos;assistant.</p> : <DiagnosticsView d={diag} />}
        </aside>
      )}

      {lightbox && (
        <div role="dialog" aria-modal="true" aria-label="Image agrandie" onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Image agrandie" className="max-h-[92vh] max-w-[94vw] rounded-lg bg-white object-contain" onClick={e => e.stopPropagation()} />
          <button type="button" onClick={() => setLightbox(null)} aria-label="Fermer" className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-gray-800 hover:bg-white"><X size={18} /></button>
        </div>
      )}
    </div>
  );
}

function ProductCard({ c, onZoom }: { c: Card; onZoom: (src: string) => void }) {
  return (
    <div className="flex gap-3 rounded-xl border border-gray-200 bg-white p-2.5 transition hover:border-nyvara-gold">
      <button type="button" onClick={() => c.image && onZoom(c.image)} className="relative shrink-0" title="Agrandir" disabled={!c.image}>
        {c.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={c.image} alt={c.title} className="h-24 w-24 rounded-lg bg-gray-50 object-contain" />
          : <div className="h-24 w-24 rounded-lg bg-gray-100" />}
        {c.discountPercent ? <span className="absolute left-1 top-1 rounded bg-red-500 px-1 text-[10px] font-semibold text-white">-{Math.round(c.discountPercent)}%</span> : null}
      </button>
      <div className="flex min-w-0 flex-1 flex-col text-xs">
        <div className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{c.title}</div>
        <div className="mt-1"><span className="text-sm font-semibold text-gray-900">{dt(c.price)}</span>
          {c.originalPrice && <span className="ml-1.5 text-gray-400 line-through">{dt(c.originalPrice)}</span>}</div>
        <div className="mt-1">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${c.available ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
            {c.available ? (c.colorName ? `${c.colorName} · disponible` : 'Disponible') : (c.colorName ? `${c.colorName} · indisponible` : 'Indisponible')}
          </span>
        </div>
        {c.availableColors.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {c.availableColors.slice(0, 5).map(name => <span key={name} className="rounded border border-gray-200 px-1.5 py-0.5 text-[10px] text-gray-500">{name}</span>)}
            {c.availableColors.length > 5 && <span className="text-[10px] text-gray-400">+{c.availableColors.length - 5}</span>}
          </div>
        )}
        <a href={c.url} target="_blank" rel="noopener noreferrer" className="mt-auto flex items-center gap-1 pt-1.5 font-medium text-nyvara-gold hover:underline">
          Voir le produit <ExternalLink size={11} />
        </a>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3 py-0.5"><span className="text-gray-500">{k}</span><span className="text-right font-medium text-gray-800 break-all">{v ?? '—'}</span></div>;
}
function Section({ title, children, open = false, badge }: { title: string; children: React.ReactNode; open?: boolean; badge?: React.ReactNode }) {
  return (
    <details open={open} className="group mb-2 rounded-lg border border-gray-100 px-3 py-2 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
        <span>{title}</span>
        <span className="flex items-center gap-2 normal-case tracking-normal">{badge}<ChevronDown size={13} className="transition group-open:rotate-180" /></span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}

function DiagnosticsView({ d }: { d: Diagnostics }) {
  const pill = (ok: boolean | null, yes: string, no: string) => ok === null ? '—'
    : <span className={`rounded px-1.5 py-0.5 ${ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>{ok ? yes : no}</span>;
  const small = (t: string) => <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">{t}</span>;
  return (
    <div>
      <Section title="Réponse" open badge={small(d.replySource === 'model' ? 'IA validée' : 'locale')}>
        <Row k="Mode" v={d.mode ? MODE_LABEL[d.mode] : '—'} />
        <Row k="Décision" v={d.replyDecision} />
        <Row k="Repli" v={d.fallbackReason} />
        {d.validationProblems.length > 0 && <div className="mt-1 rounded bg-red-50 p-2 text-red-600">Bloqué par la validation : {d.validationProblems.join(' · ')}</div>}
        <details className="mt-1"><summary className="cursor-pointer text-gray-500">Brouillon vérifié</summary><p className="mt-1 rounded bg-gray-50 p-2 text-gray-600">{d.draftReply}</p></details>
      </Section>
      <Section title="Compréhension" open badge={small(d.intent)}>
        <Row k="Signaux" v={d.signals.intents.join(', ') || '—'} />
        <Row k="Langue" v={d.signals.language} />
        <Row k="Couleurs demandées" v={d.signals.colors.join(', ') || '—'} />
        <Row k="Quantité" v={d.signals.quantity} />
        <Row k="Gouvernorat" v={d.signals.governorate} />
        {d.understanding?.reason && <Row k="Incertitude locale" v={d.understanding.reason} />}
        {d.understanding?.used && <Row k="Interprétation IA" v={d.understanding.accepted ? 'utilisée' : 'non retenue'} />}
      </Section>
      <Section title="Produit identifié" open badge={d.productId ? small(d.productId.slice(0, 8)) : undefined}>
        <Row k="Couleur" v={d.colorName ? `${d.colorName} (${d.colorId})` : '—'} />
        {d.candidates.length > 0 && <div className="mt-1 space-y-0.5">{d.candidates.map(c => (
          <div key={c.productId} className="flex justify-between gap-2 text-gray-600"><span className="truncate">{c.title}</span><span>{c.confidence !== undefined ? `${Math.round(c.confidence * 100)} %` : ''}</span></div>))}</div>}
      </Section>
      {d.recognition && (
        <Section title="Reconnaissance d'image" open badge={small(d.recognition.status)}>
          <Row k="Confiance" v={d.recognition.confidence !== null ? `${Math.round(d.recognition.confidence * 100)} %` : '—'} />
          <Row k="Cache" v={d.recognition.cache} />
          <Row k="Index" v={`${d.recognition.indexSize} images`} />
          <Row k="Appels IA vision" v={d.recognition.aiCalls} />
          <ul className="mt-1 list-disc pl-4 text-gray-500">{d.recognition.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </Section>
      )}
      <Section title="Données vérifiées (base NYVARA)" open>
        <Row k="Prix checkout" v={d.verified.price !== null ? dt(d.verified.price) : '—'} />
        <Row k="Prix barré" v={d.verified.originalPrice ? dt(d.verified.originalPrice) : '—'} />
        <Row k="Disponible" v={pill(d.verified.available, 'oui', 'non')} />
        <Row k="Couleur" v={d.verified.colorStatus} />
        <Row k="Stock produit" v={d.verified.unlimitedStock ? 'illimité' : d.verified.stock} />
        {d.verified.quote && d.verified.quote.quantity > 1 && <Row k="Devis" v={`${d.verified.quote.quantity} × = ${dt(d.verified.quote.total)}`} />}
      </Section>
      <Section title="Outils & contexte">
        <Row k="Outils appelés" v={d.tools.join(', ')} />
        <Row k="Messages récents" v={d.context.recentMessages} />
        <Row k="Produits dans FACTS" v={d.context.factsProductIds.length} />
        <details className="mt-1"><summary className="cursor-pointer text-gray-500">Mémoire envoyée</summary><pre className="mt-1 whitespace-pre-wrap rounded bg-gray-50 p-2 text-[11px] text-gray-600">{d.context.summary}</pre></details>
        {d.context.olderMessages.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-gray-500">Anciens messages pertinents ({d.context.olderMessages.length})</summary><ul className="mt-1 list-disc pl-4">{d.context.olderMessages.map((m, i) => <li key={i}>{m}</li>)}</ul></details>}
        {d.planNotes.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-gray-500">Résolution</summary><ul className="mt-1 list-disc pl-4 text-gray-500">{d.planNotes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
      </Section>
      <Section title="API & coût" badge={small(`${d.apiRequests} req · ${d.latencyMs} ms`)}>
        <Row k="Tokens (in / out)" v={`${d.tokens.input} / ${d.tokens.output}`} />
        <Row k="Coût estimé (si payant)" v={`$${d.estimatedCostUsd.toFixed(5)}`} />
        <ul className="mt-1 space-y-0.5">{d.calls.map((c, i) => (
          <li key={i} className={c.status === 'ok' ? 'text-gray-600' : 'text-amber-700'}>{c.purpose} · {c.model} · {c.status} · {c.latencyMs} ms{c.error ? ` · ${c.error}` : ''}</li>))}</ul>
      </Section>
      {d.errors.length > 0 && <Section title="Erreurs" open><ul className="list-disc pl-4 text-red-600">{d.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></Section>}
    </div>
  );
}
