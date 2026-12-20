'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Gift, Loader2, Megaphone, Save } from 'lucide-react';
import ImageUpload from '@/components/admin/ImageUpload';
import { EMPTY_CAMPAIGN, readCampaign, type CampaignSettings } from '@/lib/campaign';

type Category = { id: string; name: string | null };

/** ISO date → value for <input type="datetime-local"> in the admin's own time zone. */
function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-gray-700">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 rounded-full transition-colors ${checked ? 'bg-nyvara-gold' : 'bg-gray-300'}`}>
        <span className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
      {label}
    </label>
  );
}

const field = 'w-full rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm outline-none focus:border-nyvara-gold focus:bg-white';
const labelCls = 'mb-1.5 block text-sm font-semibold text-gray-700';

export default function CampaignPage() {
  const [campaign, setCampaign] = useState<CampaignSettings>(EMPTY_CAMPAIGN);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/homepage-settings', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})),
      fetch('/api/categories', { cache: 'no-store' }).then(r => r.json()).catch(() => ({ data: [] })),
    ]).then(([settings, cats]) => {
      setCampaign(readCampaign(settings?.campaign));
      setCategories(cats?.data ?? []);
    }).finally(() => setLoading(false));
  }, []);

  const setAnnounce = (patch: Partial<CampaignSettings['announce']>) =>
    setCampaign(c => ({ ...c, announce: { ...c.announce, ...patch } }));
  const setPack = (patch: Partial<CampaignSettings['pack']>) =>
    setCampaign(c => ({ ...c, pack: { ...c.pack, ...patch } }));
  const startFor = (hours: number) =>
    setCampaign(c => ({ ...c, endsAt: new Date(Date.now() + hours * 3_600_000).toISOString() }));

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/homepage-settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erreur');
      setCampaign(readCampaign(data.campaign));
      setMessage({ ok: true, text: 'Campagne enregistrée. Elle apparaît sur la boutique dans quelques secondes.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error && error.message !== 'Erreur' ? error.message : 'Impossible d’enregistrer. Réessayez.' });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="flex h-[60vh] items-center justify-center"><Loader2 size={32} className="lucide-spin text-nyvara-gold" /></div>;
  }

  const ended = campaign.endsAt !== null && Date.parse(campaign.endsAt) <= Date.now();

  return (
    <div className="mx-auto max-w-3xl pb-16 text-gray-900">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Campagne &amp; Pack</h1>
          <p className="mt-1 text-sm text-gray-600">Bannière du haut avec compte à rebours, et mise en avant d’un pack sur toute la boutique.</p>
        </div>
        <a className="flex items-center gap-2 text-sm underline" href="/" target="_blank" rel="noopener noreferrer">Voir la boutique <ExternalLink size={14} /></a>
      </div>

      <div className="space-y-6">
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-gray-100">
          <h2 className="mb-5 flex items-center gap-2 text-lg font-bold"><Megaphone size={20} className="text-nyvara-gold" /> Bannière promotionnelle</h2>
          <Toggle checked={campaign.announce.enabled} onChange={enabled => setAnnounce({ enabled })} label="Bannière activée" />
          <div className="mt-5">
            <label className={labelCls} htmlFor="announce-text">Texte promotionnel</label>
            <input id="announce-text" className={field} maxLength={120} placeholder="Livraison gratuite · Pack de Noël disponible"
              value={campaign.announce.text} onChange={e => setAnnounce({ text: e.target.value })} />
          </div>
          <div className="mt-5">
            <span className={labelCls}>Fin de la promotion (compte à rebours)</span>
            <div className="mb-3 flex flex-wrap gap-2">
              {[24, 48].map(hours => (
                <button key={hours} type="button" onClick={() => startFor(hours)}
                  className="rounded-lg bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100">
                  + Démarrer {hours}h
                </button>
              ))}
              {campaign.endsAt && <button type="button" onClick={() => setCampaign(c => ({ ...c, endsAt: null }))}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50">Sans fin</button>}
            </div>
            <input type="datetime-local" className={field} value={toLocalInput(campaign.endsAt)}
              onChange={e => setCampaign(c => ({ ...c, endsAt: e.target.value ? new Date(e.target.value).toISOString() : null }))} />
            <p className={`mt-2 text-xs ${ended ? 'font-semibold text-red-700' : 'text-gray-500'}`}>
              {ended ? 'Cette date est passée : la bannière et le pack ne s’affichent plus.'
                : 'À cette date, la bannière et la mise en avant du pack disparaissent automatiquement. Vide = sans fin, sans compte à rebours.'}
            </p>
          </div>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-gray-100">
          <h2 className="mb-5 flex items-center gap-2 text-lg font-bold"><Gift size={20} className="text-nyvara-gold" /> Pack en vedette</h2>
          <Toggle checked={campaign.pack.enabled} onChange={enabled => setPack({ enabled })} label="Mettre le pack en avant sur la boutique" />
          <p className="mt-2 text-xs text-gray-500">Quand c’est activé : le pack remplace le grand bandeau de l’accueil, une rangée « pack » apparaît, un lien doré s’ajoute au menu, et une fenêtre s’ouvre à l’arrivée des visiteurs.</p>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="pack-category">Catégorie du pack</label>
              <select id="pack-category" className={field} value={campaign.pack.categoryId ?? ''} onChange={e => setPack({ categoryId: e.target.value || null })}>
                <option value="">— Choisir plus tard (le bouton mène à la boutique) —</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name || category.id}</option>)}
              </select>
              <p className="mt-1.5 text-xs text-gray-500">Créez d’abord la catégorie (ex. « Packs Noël ») dans Catégories, ajoutez-y vos coffrets, puis choisissez-la ici.</p>
            </div>
            <div>
              <label className={labelCls} htmlFor="pack-badge">Badge</label>
              <input id="pack-badge" className={field} maxLength={40} placeholder="Nouveau · Édition limitée" value={campaign.pack.badge} onChange={e => setPack({ badge: e.target.value })} />
            </div>
            <div>
              <label className={labelCls} htmlFor="pack-nav">Lien du menu</label>
              <input id="pack-nav" className={field} maxLength={24} placeholder="Pack Noël" value={campaign.pack.navLabel} onChange={e => setPack({ navLabel: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="pack-title">Titre</label>
              <input id="pack-title" className={field} maxLength={70} placeholder="Le Pack de Noël" value={campaign.pack.title} onChange={e => setPack({ title: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="pack-subtitle">Description</label>
              <textarea id="pack-subtitle" className={`${field} min-h-20`} maxLength={180} placeholder="Lunettes, montre et accessoires réunis dans un coffret prêt à offrir."
                value={campaign.pack.subtitle} onChange={e => setPack({ subtitle: e.target.value })} />
            </div>
            <div>
              <label className={labelCls} htmlFor="pack-cta">Texte du bouton</label>
              <input id="pack-cta" className={field} maxLength={32} placeholder="Découvrir le pack" value={campaign.pack.ctaLabel} onChange={e => setPack({ ctaLabel: e.target.value })} />
            </div>
            <div className="flex items-end pb-2">
              <Toggle checked={campaign.pack.popup} onChange={popup => setPack({ popup })} label="Fenêtre « Nouveau pack » à l’arrivée" />
            </div>
            <div className="sm:col-span-2">
              <span className={labelCls}>Photo du pack (bandeau et fenêtre)</span>
              <ImageUpload value={campaign.pack.imageUrl || ''} onChange={url => setPack({ imageUrl: url || null })}
                onUploading={setUploading} folder="gallery" requireSquare={false} />
              <p className="mt-1.5 text-xs text-gray-500">Sans photo, la photo actuelle de l’accueil est utilisée.</p>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={save} disabled={saving || uploading}
            className="flex items-center gap-2 rounded-lg bg-black px-6 py-3 font-semibold text-white disabled:opacity-50">
            {saving ? <Loader2 size={18} className="lucide-spin" /> : <Save size={18} />} Sauvegarder les modifications
          </button>
          {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-800' : 'text-red-700'}`}>{message.text}</p>}
        </div>
      </div>
    </div>
  );
}
