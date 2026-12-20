'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ExternalLink, Snowflake, Sparkles } from 'lucide-react';

const themes = [
  { id: 'default', title: 'Original', icon: Sparkles, description: 'Fond sombre et reflets dorés.', background: 'linear-gradient(120deg, #100f0d, #382b1b)' },
  { id: 'winter', title: 'Hiver', icon: Snowflake, description: 'Midnight Winter · Collection hiver 2027.', background: 'linear-gradient(120deg, #0D0F12, #1C2A38)' },
] as const;
type Theme = typeof themes[number]['id'];

export default function ThemePicker({ initial }: { initial: Theme }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [choice, setChoice] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function apply() {
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/homepage-settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active_theme: choice }),
      });
      if (!response.ok || (await response.json()).active_theme !== choice) throw new Error();
      setSaved(choice);
      setMessage('Thème appliqué à la boutique.');
      router.refresh();
    } catch {
      setMessage('Impossible d’appliquer le thème. Vérifiez votre connexion et réessayez.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl text-gray-900">
      <h1 className="text-2xl font-bold">Thème de l’accueil</h1>
      <p className="mt-2 mb-6 text-sm text-gray-600">Le thème s’applique à toute la boutique (Accueil, Boutique, en-tête, pied de page) sans changer la photo, les produits ni les prix.</p>
      <fieldset disabled={saving} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <legend className="sr-only">Choisissez un thème</legend>
        {themes.map(({ id, title, icon: Icon, description, background }) => (
          <label key={id} className={`cursor-pointer overflow-hidden rounded-2xl border bg-white focus-within:ring-2 focus-within:ring-gray-800 ${choice === id ? 'border-nyvara-gold ring-1 ring-nyvara-gold' : 'border-gray-200'}`}>
            <span className="flex h-28 items-center justify-center" style={{ background }}>
              <Icon aria-hidden size={46} strokeWidth={1.3} color={id === 'winter' ? '#F5F2EC' : '#dcb977'} />
            </span>
            <span className="flex items-center gap-3 px-5 pt-4">
              <input type="radio" name="active_theme" value={id} checked={choice === id}
                onChange={() => { setChoice(id); setMessage(''); }} className="size-4 accent-black" />
              <strong>{title}</strong>
              {saved === id && <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-emerald-800"><Check size={15} /> Actif</span>}
            </span>
            <span className="block px-5 pt-2 pb-5 text-sm text-gray-600">{description}</span>
          </label>
        ))}
      </fieldset>
      <div className="mt-6 flex flex-wrap items-center gap-5 text-sm">
        <button type="button" onClick={apply} disabled={saving || saved === choice}
          className="rounded-lg bg-black px-5 py-3 font-semibold text-white disabled:opacity-50">
          {saving ? 'Enregistrement…' : 'Appliquer le thème'}
        </button>
        <a className="flex items-center gap-2 underline" href="/" target="_blank" rel="noopener noreferrer">
          Voir l’accueil <ExternalLink size={14} />
        </a>
      </div>
      <p className="mt-4 text-sm" role="status">{message}</p>
    </div>
  );
}
