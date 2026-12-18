'use client';

import { useEffect, useState } from 'react';
import { Camera, Check, Copy, ExternalLink, Loader2, MessageCircle, Plug, RefreshCw, Trash2, X } from 'lucide-react';
import { showAdminError } from '@/lib/admin-error';
import { showAdminSuccess } from '@/lib/admin-success';

interface Account { id: string; platform: 'messenger' | 'instagram'; name: string | null; mode: 'off' | 'read_only' | 'ai'; status: string; last_error: string | null; last_event_at: string | null; conversations: number }
interface Data {
  config: { appId: boolean; appSecret: boolean; loginConfigId: boolean; verifyToken: boolean; encryptionKey: boolean; graphVersion: string; tablesReady: boolean };
  webhookUrl: string; redirectUri: string; scopes: string[]; accounts: Account[];
}

const MODES: { id: Account['mode']; label: string; hint: string }[] = [
  { id: 'off', label: 'Désactivé', hint: 'Messages ignorés' },
  { id: 'read_only', label: 'Lecture seule', hint: 'Messages enregistrés, l’IA ne répond pas' },
  { id: 'ai', label: 'IA répond', hint: 'L’assistant répond aux clients' },
];

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs">
      <span className="shrink-0 text-gray-500">{label}</span>
      <code className="min-w-0 flex-1 truncate text-gray-800">{value}</code>
      <button type="button" aria-label={`Copier ${label}`} onClick={() => { navigator.clipboard.writeText(value); showAdminSuccess('Copié.'); }}
        className="rounded p-1 text-gray-400 hover:text-nyvara-gold"><Copy size={13} /></button>
    </div>
  );
}

export default function AiChannelsPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [reload, setReload] = useState(0);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/ai/channels', { cache: 'no-store' }).then(r => r.json()).then(json => {
      if (!alive) return;
      if (json.error) showAdminError(json.error); else setData(json.data);
    });
    return () => { alive = false; };
  }, [reload]);

  // The popup tells us when Facebook is done.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'nyvara-meta') return;
      setConnecting(false);
      if (e.data.ok) showAdminSuccess(e.data.message); else showAdminError(e.data.message);
      setReload(x => x + 1);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const connect = () => {
    const w = 600, h = 760;
    const win = window.open('/api/ai/meta/connect', 'nyvara-meta', `width=${w},height=${h},left=${(screen.width - w) / 2},top=${(screen.height - h) / 2}`);
    if (!win) { showAdminError('Le navigateur a bloqué la fenêtre : autorisez les pop-ups pour ce site.'); return; }
    setConnecting(true);
    const timer = setInterval(() => { if (win.closed) { clearInterval(timer); setConnecting(false); setReload(x => x + 1); } }, 800);
  };

  const call = async (url: string, method: string, body?: unknown, ok?: string) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) showAdminError(json.error ?? 'Action impossible.'); else if (ok) showAdminSuccess(ok);
    setReload(x => x + 1);
  };

  if (!data) return <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>;
  const c = data.config;
  const ready = c.appId && c.appSecret && c.verifyToken && c.encryptionKey && c.tablesReady;
  const checks: [boolean, string][] = [
    [c.tablesReady, 'Tables de la base (migration 022 appliquée)'], [c.appId, 'META_APP_ID'], [c.appSecret, 'META_APP_SECRET'],
    [c.verifyToken, 'META_WEBHOOK_VERIFY_TOKEN'], [c.encryptionKey, 'AI_TOKEN_ENCRYPTION_KEY'],
    [c.loginConfigId, 'META_LOGIN_CONFIG_ID (optionnel, recommandé)'],
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="text-sm font-semibold text-gray-900">Messenger & Instagram</h2>
            <p className="mt-1 text-sm text-gray-500">
              Un clic : une fenêtre Facebook s’ouvre, choisissez la page NYVARA (et son Instagram), validez. Chaque compte démarre en
              « Lecture seule » : rien n’est envoyé aux clients tant que vous ne passez pas en « IA répond ».
            </p>
          </div>
          <button type="button" onClick={connect} disabled={!ready || connecting}
            className="flex items-center gap-2 rounded-lg bg-[#1877F2] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40">
            {connecting ? <Loader2 size={16} className="animate-spin" /> : <Plug size={16} />} Connecter Facebook & Instagram
          </button>
        </div>
        {!ready && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Complétez d’abord la configuration ci-dessous (étapes 1 à 4 du guide).</p>}

        <div className="mt-4 space-y-2">
          {data.accounts.length === 0 && <p className="text-sm text-gray-400">Aucun compte connecté.</p>}
          {data.accounts.map(a => (
            <div key={a.id} className="flex flex-col gap-3 rounded-xl border border-gray-200 p-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                {a.platform === 'instagram' ? <Camera size={20} className="shrink-0 text-pink-600" /> : <MessageCircle size={20} className="shrink-0 text-[#1877F2]" />}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-gray-900">{a.name ?? a.platform}</div>
                  <div className="text-xs text-gray-500">
                    {a.platform === 'instagram' ? 'Instagram' : 'Messenger'} · {a.conversations} conversation(s)
                    {a.last_event_at ? ` · dernier message ${new Date(a.last_event_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ' · aucun message reçu'}
                  </div>
                  {a.status === 'error' && <div className="text-xs text-red-600">{a.last_error}</div>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-gray-200 p-0.5">
                  {MODES.map(m => (
                    <button key={m.id} type="button" title={m.hint}
                      onClick={() => { if (m.id !== 'ai' || confirm('L’assistant va répondre aux vrais clients de ce compte. Continuer ?')) call(`/api/ai/channels/${a.id}`, 'PATCH', { mode: m.id }, `Mode : ${m.label}`); }}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium ${a.mode === m.id ? (m.id === 'ai' ? 'bg-green-600 text-white' : 'bg-nyvara-gold text-white') : 'text-gray-600 hover:bg-gray-50'}`}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <button type="button" aria-label="Déconnecter" title="Déconnecter"
                  onClick={() => confirm(`Déconnecter ${a.name ?? 'ce compte'} ?`) && call(`/api/ai/channels/${a.id}`, 'DELETE', undefined, 'Compte déconnecté.')}
                  className="rounded-lg border border-gray-200 p-2 text-gray-400 hover:text-red-500"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Configuration (Coolify)</h2>
            <button type="button" onClick={() => setReload(x => x + 1)} aria-label="Actualiser" className="rounded p-1 text-gray-400 hover:text-nyvara-gold"><RefreshCw size={14} /></button>
          </div>
          <ul className="space-y-1.5 text-sm">
            {checks.map(([ok, label]) => (
              <li key={label} className="flex items-center gap-2">{ok ? <Check size={15} className="text-green-600" /> : <X size={15} className="text-red-500" />}<span className={ok ? 'text-gray-700' : 'text-gray-500'}>{label}</span></li>
            ))}
          </ul>
          <p className="text-xs text-gray-500">Valeurs jamais affichées. Version Graph API : {c.graphVersion}.</p>
          <CopyField label="URL de rappel OAuth" value={data.redirectUri} />
          <CopyField label="URL Webhook" value={data.webhookUrl} />
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 text-sm shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-gray-900">Guide : connecter Meta, étape par étape</h2>
          <ol className="list-decimal space-y-2.5 pl-5 text-gray-700">
            <li><b>Business Suite :</b> la page Facebook NYVARA et le compte Instagram (professionnel) doivent appartenir à votre portefeuille Business et être liés entre eux. Instagram → Paramètres → Messages → autorisez « l’accès aux messages » pour les outils connectés.</li>
            <li><b>Créer l’app :</b> sur <a className="text-nyvara-gold underline" href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer">developers.facebook.com/apps <ExternalLink size={11} className="inline" /></a> → Créer une app → type <b>Business</b>, rattachée au portefeuille NYVARA. Ajoutez les produits <b>Messenger</b>, <b>Instagram</b> et <b>Facebook Login for Business</b>.</li>
            <li><b>Login :</b> Facebook Login for Business → Paramètres → « URI de redirection OAuth valides » : collez l’<i>URL de rappel OAuth</i> ci-contre. (Recommandé : créez une Configuration avec les permissions {data.scopes.join(', ')} et mettez son ID dans META_LOGIN_CONFIG_ID.)</li>
            <li><b>Coolify :</b> ajoutez META_APP_ID et META_APP_SECRET (Paramètres de l’app → Général), META_WEBHOOK_VERIFY_TOKEN (un mot de passe long que vous inventez), AI_TOKEN_ENCRYPTION_KEY (un autre secret long), puis redéployez.</li>
            <li><b>Webhook :</b> dans l’app, Messenger → Paramètres → Webhooks : URL de rappel = <i>URL Webhook</i>, jeton = META_WEBHOOK_VERIFY_TOKEN, cochez <code>messages</code>, <code>messaging_postbacks</code>, <code>message_echoes</code>. Faites de même pour Instagram (champ <code>messages</code>).</li>
            <li><b>Connecter :</b> cliquez « Connecter Facebook & Instagram », choisissez la page NYVARA et son Instagram, validez. Ils apparaissent ici en « Lecture seule ».</li>
            <li><b>Tester :</b> l’app reste en mode développement : seuls les comptes ayant un rôle sur l’app (vous, votre équipe) reçoivent des réponses. Passez en « IA répond » et écrivez à la page depuis votre compte.</li>
            <li><b>Ouvrir aux clients :</b> demandez l’accès avancé (App Review) pour <code>pages_messaging</code> et <code>instagram_manage_messages</code> avec une courte vidéo (conversation + reprise par un humain), puis passez l’app en mode Live.</li>
          </ol>
          <p className="mt-3 text-xs text-gray-500">Si un membre de l’équipe répond depuis Business Suite, l’IA se met en pause pour ce client (12 h). L’IA ne répond que dans les 24 h suivant le dernier message du client (règle Meta).</p>
        </section>
      </div>
    </div>
  );
}
