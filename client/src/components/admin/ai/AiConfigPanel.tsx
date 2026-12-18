'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, Save } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';

interface Settings {
  assistant: { mode: 'local' | 'hybrid' | 'enhanced'; replyDelayMinSec: number; replyDelayMaxSec: number; provider: string; model: string; visionModel: string; temperature: number; maxOutputTokens: number; reasoning: string; useJsonSchema: boolean; instructions: string; recentMessages: number; llmEnabled: boolean; visionLlmEnabled: boolean };
  limits: { requestsPerMinute: number; requestsPerDay: number; maxCallsPerTurn: number; maxImageBytes: number; maxImageSide: number; requestTimeoutMs: number; retries: number };
  vision: { confidentDistance: number; plausibleDistance: number; minMargin: number; confident: number; plausible: number };
  pricing: { label: string; inputPerMillion: number; outputPerMillion: number };
  orders: { mode: 'off' | 'draft' | 'create' };
}

const input = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-nyvara-gold';
const label = 'mb-1 block text-xs font-medium text-gray-600';

export default function AiConfigPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [defaults, setDefaults] = useState<Settings | null>(null);
  const [providers, setProviders] = useState<string[]>([]);
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>({});
  const [keyVariables, setKeyVariables] = useState<Record<string, string>>({});
  const [models, setModels] = useState<{ id: string; label?: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    fetch('/api/ai/settings', { cache: 'no-store' }).then(r => r.json()).then(json => {
      if (json.error) { showAdminError(json.error); return; }
      setSettings(json.data); setDefaults(json.defaults); setProviders(json.providers);
      setKeyStatus(json.providerConfigured ?? {}); setKeyVariables(json.keyVariables ?? {});
    });
  }, []);

  if (!settings) return <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>;

  const set = <S extends keyof Settings>(section: S, key: keyof Settings[S], value: unknown) =>
    setSettings(s => s && ({ ...s, [section]: { ...s[section], [key]: value } }));
  const num = <S extends keyof Settings>(section: S, key: keyof Settings[S]) => ({
    value: String(settings[section][key] as number),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(section, key, Number(e.target.value)),
    type: 'number', className: input,
  });

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/ai/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) { showAdminError(json.error ?? 'Enregistrement impossible.'); return; }
    setSettings(json.data); showAdminSuccess('Configuration IA enregistrée.');
  };

  const loadModels = async () => {
    setLoadingModels(true);
    const res = await fetch('/api/ai/models', { cache: 'no-store' });
    const json = await res.json();
    setLoadingModels(false);
    if (!res.ok) { showAdminError(json.error ?? 'Modèles indisponibles.'); return; }
    setModels(json.data);
  };

  const provider = settings.assistant.provider;
  const keyConfigured = keyStatus[provider] ?? false;
  const keyVar = keyVariables[provider] ?? 'AI_SALES_GEMINI_API_KEY';
  const modes = [
    { id: 'local', title: 'Intelligence locale', text: 'Aucun appel IA. Réponses vérifiées instantanées, 0 $.' },
    { id: 'hybrid', title: 'Hybride économique', text: 'Local pour les questions simples (prix, couleurs, stock, livraison). IA seulement si le message est incertain, ouvert (objection, moins cher, plusieurs produits) ou si l’image n’est pas reconnue localement. Recommandé.' },
    { id: 'enhanced', title: 'IA renforcée', text: 'L’IA reformule chaque réponse (plus naturel, plus d’appels et de quota).' },
  ] as const;

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-900">Mode de traitement</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {modes.map(m => (
            <label key={m.id} className={`cursor-pointer rounded-xl border p-4 text-sm transition ${settings.assistant.mode === m.id ? 'border-nyvara-gold bg-nyvara-gold/5 ring-1 ring-nyvara-gold' : 'border-gray-200 hover:border-gray-300'}`}>
              <span className="flex items-center gap-2 font-medium text-gray-900">
                <input type="radio" name="ai-mode" checked={settings.assistant.mode === m.id} onChange={() => set('assistant', 'mode', m.id)} />
                {m.title}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-gray-500">{m.text}</span>
            </label>
          ))}
        </div>
        <div className="border-t border-gray-100 pt-3">
          <h3 className="mb-2 text-sm font-semibold text-gray-900">Commandes dans la conversation</h3>
          <div className="grid gap-2 md:grid-cols-3">
            {([['draft', 'Brouillon à valider (recommandé)', 'L’assistant prend la commande ; l’équipe la vérifie et la crée en un clic (onglet Commandes IA).'],
              ['create', 'Création directe', 'La commande est créée tout de suite dans Commandes (mêmes règles que le site : prix, couleur, stock).'],
              ['off', 'Désactivé', 'L’assistant renvoie vers le site pour commander.']] as const).map(([id, title, text]) => (
              <label key={id} className={`cursor-pointer rounded-xl border p-3 text-sm ${settings.orders?.mode === id ? 'border-nyvara-gold bg-nyvara-gold/5 ring-1 ring-nyvara-gold' : 'border-gray-200'}`}>
                <span className="flex items-center gap-2 font-medium text-gray-900"><input type="radio" name="ai-orders" checked={settings.orders?.mode === id} onChange={() => set('orders', 'mode', id)} />{title}</span>
                <span className="mt-1 block text-xs text-gray-500">{text}</span>
              </label>
            ))}
          </div>
        </div>
        <p className="text-xs text-gray-500">Dans tous les modes, prix, stock, couleurs et liens viennent de la base et chaque réponse IA est vérifiée. Téléphones, e-mails, adresses et noms sont masqués avant tout envoi au fournisseur.</p>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-gray-900">Modèle IA</h2>
          <div className={`rounded-lg px-3 py-2 text-xs ${keyConfigured ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
            Clé dédiée à l’assistant (<code>{keyVar}</code>) : {keyConfigured ? 'configurée côté serveur.' : 'non configurée. L’assistant fonctionne en intelligence locale, sans IA.'}
            <span className="mt-1 block text-[11px] opacity-80">Séparée de la clé d’analyse produit (GEMINI_API_KEY), qui n’est jamais utilisée ici. La valeur de la clé n’est jamais affichée.</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Fournisseur</label>
              <select className={input} value={settings.assistant.provider} onChange={e => set('assistant', 'provider', e.target.value)}>
                {providers.map(p => <option key={p} value={p}>{p}</option>)}
              </select></div>
            <div><label className={label}>Raisonnement du modèle</label>
              <select className={input} value={settings.assistant.reasoning} onChange={e => set('assistant', 'reasoning', e.target.value)}>
                <option value="default">Par défaut du modèle</option><option value="off">Désactivé (moins cher)</option><option value="low">Faible</option>
              </select></div>
            <div><label className={label}>Modèle de conversation</label>
              <input className={input} list="ai-models" value={settings.assistant.model} onChange={e => set('assistant', 'model', e.target.value)} /></div>
            <div><label className={label}>Modèle vision (images)</label>
              <input className={input} list="ai-models" value={settings.assistant.visionModel} onChange={e => set('assistant', 'visionModel', e.target.value)} /></div>
            <datalist id="ai-models">{models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
          </div>
          <button type="button" onClick={loadModels} className="flex items-center gap-2 text-xs font-medium text-nyvara-gold hover:underline">
            {loadingModels ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Charger les modèles disponibles pour la clé
          </button>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className={label}>Température</label><input step="0.1" {...num('assistant', 'temperature')} /></div>
            <div><label className={label}>Tokens max (réponse)</label><input {...num('assistant', 'maxOutputTokens')} /></div>
            <div><label className={label}>Messages récents envoyés</label><input {...num('assistant', 'recentMessages')} /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Délai avant réponse : min (s), comme un humain</label><input {...num('assistant', 'replyDelayMinSec')} /></div>
            <div><label className={label}>Délai avant réponse : max (s), 0 = instantané</label><input {...num('assistant', 'replyDelayMaxSec')} /></div>
          </div>
          <div className="space-y-2 text-sm">
            {([['visionLlmEnabled', 'Utiliser l’IA vision quand la correspondance locale est incertaine (modes hybride et renforcé)'],
              ['useJsonSchema', 'Sortie JSON structurée (schéma)']] as const).map(([k, text]) => (
              <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={settings.assistant[k]} onChange={e => set('assistant', k, e.target.checked)} />{text}</label>
            ))}
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-gray-900">Limites (protection du quota gratuit)</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label}>Requêtes API / minute</label><input {...num('limits', 'requestsPerMinute')} /></div>
            <div><label className={label}>Requêtes API / jour</label><input {...num('limits', 'requestsPerDay')} /></div>
            <div><label className={label}>Appels IA max par tour</label><input {...num('limits', 'maxCallsPerTurn')} /></div>
            <div><label className={label}>Nouvelles tentatives (erreurs passagères)</label><input {...num('limits', 'retries')} /></div>
            <div><label className={label}>Taille image max (octets)</label><input {...num('limits', 'maxImageBytes')} /></div>
            <div><label className={label}>Côté image max envoyé (px)</label><input {...num('limits', 'maxImageSide')} /></div>
            <div><label className={label}>Délai max par requête (ms)</label><input {...num('limits', 'requestTimeoutMs')} /></div>
          </div>
          <h2 className="pt-2 text-sm font-semibold text-gray-900">Seuils de reconnaissance d&apos;image</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className={label}>Distance « sûre » (≤, 0–1)</label><input step="0.01" {...num('vision', 'confidentDistance')} /></div>
            <div><label className={label}>Distance « plausible » (≤, 0–1)</label><input step="0.01" {...num('vision', 'plausibleDistance')} /></div>
            <div><label className={label}>Marge min. (0–1)</label><input step="0.01" {...num('vision', 'minMargin')} /></div>
            <div><label className={label}>Confiance « sûre »</label><input step="0.01" {...num('vision', 'confident')} /></div>
            <div><label className={label}>Confiance « plausible »</label><input step="0.01" {...num('vision', 'plausible')} /></div>
          </div>
          <h2 className="pt-2 text-sm font-semibold text-gray-900">Estimation du coût (si payant)</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className={label}>$ / 1M tokens entrée</label><input step="0.01" {...num('pricing', 'inputPerMillion')} /></div>
            <div><label className={label}>$ / 1M tokens sortie</label><input step="0.01" {...num('pricing', 'outputPerMillion')} /></div>
          </div>
        </section>
      </div>

      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-900">Instructions de communication</h2>
          {defaults && <button type="button" onClick={() => set('assistant', 'instructions', defaults.assistant.instructions)} className="text-xs text-gray-500 hover:underline">Rétablir le texte par défaut</button>}
        </div>
        <p className="text-xs text-gray-500">Style, ton, emojis, salutations. Les règles de vérité (prix, stock, liens, pas d&apos;invention) sont ajoutées automatiquement et ne peuvent pas être désactivées ici.</p>
        <textarea rows={8} className={`${input} font-mono text-xs`} value={settings.assistant.instructions} onChange={e => set('assistant', 'instructions', e.target.value)} />
      </section>

      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={saving} className="flex items-center gap-2 rounded-lg bg-nyvara-gold px-5 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Enregistrer
        </button>
      </div>
    </div>
  );
}
