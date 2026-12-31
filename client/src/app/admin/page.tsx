'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { syncWarning } from '@/lib/shipment-status';
import { defaults, campaign, validInputs, type Inputs } from '@/lib/monthly-report';
import Link from 'next/link';
import { RefreshCw, Wallet, Truck, Users, Megaphone } from 'lucide-react';
import styles from './dashboard.module.css';

type Week = {
  lost: number;
  first_day: string;
  last_day: string;
  orders: number;
  delivered: number;
  returned: number;
  sales: number;
};
type Report = {
  report: { inputs: Inputs; revision: number } | null;
  month: string;
  orders: number;
  lifetime: number;
  open_count: number;
  open_value: number | null;
  open_cost: number | null;
  no_tracking: number;
  awaiting_sync: number;
  delivered: number;
  returned: number;
  incomplete: number;
  unpriced: number;
  blocking_products: { product_id: string; title: string; orders: number }[] | null;
  blocking_orders: { id: string; customer_name: string | null; day: string; reason: string }[] | null;
  sales: number;
  lost: number;
  costs: number;
  catalog: number | null;
  buyers: number;
  returning: number;
  repeat: number;
  assistant: number;
  today: number;
  weeks: Week[];
  states: Record<string, number> | null;
  cities: { city: string; n: number; returns: number }[] | null;
  stock: { title: string; stock: number }[] | null;
  products:
    { product_id: string; title: string; units: number; returns: number; margin: number | null }[] | null;
  recent: { id: string; customer_name: string; day: string; state: string; amount: number | null }[] | null;
};

const currency = new Intl.NumberFormat('fr-TN', {
  style: 'currency',
  currency: 'TND',
  currencyDisplay: 'code',
});
const money = (value: number | null) => (value === null ? '—' : currency.format(value));
const rate = (n: number, total: number) =>
  total ? ((100 * n) / total).toFixed(1).replace('.', ',') + ' %' : '—';
const currentMonth = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);
const initial: Inputs = { ...defaults, campaigns: [campaign] };

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

function legacyInputs(month: string) {
  try {
    const saved = JSON.parse(localStorage.getItem('nyvara_report_' + month) || 'null');
    if (saved && validInputs({ ...defaults, ...saved })) return { ...defaults, ...saved } as Inputs;
  } catch { /* Private browsing may block access to older entries. */ }
  return null;
}

function Dashboard({ data: d, setDirty }: { data: Report; setDirty: (dirty: boolean) => void }) {
  const [legacy] = useState(() => d.report ? null : legacyInputs(d.month));
  const [inputs, setInputs] = useState<Inputs>(d.report?.inputs ?? legacy ?? initial);
  const [revision, setRevision] = useState(d.report?.revision ?? 0);
  const [notice, setNotice] = useState(legacy ? 'Anciennes saisies locales à enregistrer.' : '');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(Boolean(legacy));

  function update(next: Inputs) {
    setInputs(next);
    setChanged(true);
    setDirty(true);
    setNotice('Modifications non enregistrées');
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const response = await fetch('/api/orders/stats', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: d.month, inputs, revision }),
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error || 'Enregistrement impossible.');
        return;
      }
      setRevision(result.revision);
      setNotice('Enregistré pour tous les administrateurs.');
      setChanged(false);
      setDirty(false);
    } catch {
      setNotice('Enregistrement impossible. Vérifiez votre connexion et réessayez.');
    } finally {
      setSaving(false);
    }
  }

  function field(id: keyof typeof defaults, label: string) {
    return (
      <label>
        {label}
        <input
          type="number"
          min="0"
          step={id === 'visits' || id === 'conversions' ? 1 : 0.001}
          placeholder="—"
          value={inputs[id]}
          onChange={(event) => {
            if (event.target.validity.valid || !event.target.value)
              update({ ...inputs, [id]: event.target.value });
          }}
        />
      </label>
    );
  }
  const shipping = d.delivered * Number(inputs.delivery || 8);
  const returns = d.returned * Number(inputs.back || 3);
  const fees = shipping + returns;
  const ads = inputs.campaigns.reduce((sum, item) => sum + Number(item.spend), 0);
  const sales = d.unpriced ? null : d.sales;
  const net = sales === null ? null : sales - Number(inputs.refunds);
  const contribution = net === null || d.incomplete ? null : net - d.costs - fees - ads;
  const result = contribution === null ? null : contribution - Number(inputs.expenses || 0);
  const [selectedWeek, setSelectedWeek] = useState('');
  const period = d.weeks.find(week => week.first_day === selectedWeek) ?? d;
  const resolved = period.delivered + period.returned;
  const closed = d.delivered + d.returned;
  const potential = d.open_value === null || d.open_cost === null
    ? null : d.open_value - d.open_cost - d.open_count * Number(inputs.delivery || 8);
  const maxSales = Math.max(1, ...d.weeks.map((w) => w.sales));
  const partial = inputs.campaigns.some((item) => !item.spend) || !inputs.refunds || !inputs.expenses;
  return (
    <>
      <div className={styles.saveBar}>
        <span role="status">{saving ? 'Enregistrement…' : notice || 'Saisies partagées entre appareils'}</span>
        <button type="button" disabled={!changed || saving} onClick={save}>Enregistrer le mois</button>
      </div>
      <fieldset className={styles.report} disabled={saving}>
      {d.open_count > 0 && (
        <section className={styles.pipeline}>
          <h2>Commandes en cours · {d.open_count}</h2>
          <div>
            <span>Valeur des commandes <strong>{money(d.open_value)}</strong></span>
            <span>Coût des produits <strong>{money(d.open_cost)}</strong></span>
            <span>Marge si tout est livré <strong>{money(potential)}</strong></span>
          </div>
          <p>Préparation, acheminement et vérification. Marge après livraison, avant publicité et autres charges.</p>
          {d.open_cost === null && <p>Coûts d’achat ou articles manquants. Marge prévisionnelle indisponible.</p>}
          {d.no_tracking > 0 && <p>{d.no_tracking} sans code de suivi. <Link href="/admin/orders">Vérifier les commandes</Link></p>}
          {d.awaiting_sync > 0 && <p>{d.awaiting_sync} avec suivi Cosmos en attente du résultat de livraison.</p>}
          {!closed && <p className={styles.alert}>Aucune livraison ni aucun retour enregistré pour ce mois. Le taux de retour sera disponible dès la première issue connue.</p>}
        </section>
      )}
      <div className={styles.metrics}>
        <article>
          <span>Ventes livrées</span>
          <b>{money(sales)}</b>
          <small>
            {d.delivered} livraisons · Panier{' '}
            {money(sales !== null && d.delivered ? sales / d.delivered : null)}
          </small>
        </article>
        <article>
          <span>Résultat estimé avant impôt</span>
          <b>{money(result)}</b>
          <small>
            {result === null ? <a href="#a-completer">Données à compléter</a> : 'Marge ' + rate(result, net ?? 0)}{' '}
            {partial && '· Saisie partielle'}
          </small>
        </article>
        <article>
          <span>Commandes du mois</span>
          <b>{d.orders}</b>
          <small>
            {d.today} aujourd’hui · {d.lifetime} au total
          </small>
        </article>
        <article>
          <span>Taux de retour</span>
          <b>{rate(d.returned, closed)}</b>
          <small>
            {d.returned} retours sur {closed} issues connues
          </small>
        </article>
      </div>
      <div className={styles.grid}>
        <section>
          <h2>
            <Wallet /> Ventes et marge
          </h2>
          <Row label="Valeur catalogue actuelle">{money(d.catalog)}</Row>
          <Row label="Écart catalogue − ventes">
            {money(d.catalog === null || sales === null ? null : d.catalog - sales)}
          </Row>
          <Row label="Total livré après remises">{money(sales)}</Row>
          <Row label="Remboursements saisis">{money(inputs.refunds ? Number(inputs.refunds) : null)}</Row>
          <Row label="Ventes nettes estimées">{money(net)}</Row>
          <Row label="Coût d’achat des articles livrés">{money(d.incomplete ? null : d.costs)}</Row>
          <Row label={d.delivered + ' livraisons Cosmos'}>{money(shipping)}</Row>
          <Row label={d.returned + ' retours Cosmos'}>{money(returns)}</Row>
          <Row label="Publicité saisie">{money(inputs.campaigns.some((c) => c.spend) ? ads : null)}</Row>
          <Row label="Contribution estimée">{money(contribution)}</Row>
          <Row label="Autres charges">{money(inputs.expenses ? Number(inputs.expenses) : null)}</Row>
          <div className={styles.total}>
            <Row label="Résultat estimé avant impôt">{money(result)}</Row>
          </div>
          {!!(d.incomplete || d.unpriced) && (
            <div id="a-completer" className={styles.blocking}>
              <p className={styles.alert}>
                {d.incomplete} commande(s) livrée(s) sans coût complet · {d.unpriced} sans total.
              </p>
              {d.blocking_products && (
                <>
                  <h3>Prix d’achat à saisir · {d.blocking_products.length}</h3>
                  <ul>
                    {d.blocking_products.map((p) => (
                      <li key={p.product_id}>
                        <Link href={'/admin/products?search=' + encodeURIComponent(p.title)}>{p.title}</Link>
                        <span>{p.orders} commande(s)</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {d.blocking_orders && (
                <>
                  <h3>Commandes à vérifier · {d.blocking_orders.length}</h3>
                  <ul>
                    {d.blocking_orders.map((o) => (
                      <li key={o.id}>
                        <span>{o.day.slice(-2)} · {o.customer_name || 'Sans nom'} #{o.id.slice(0, 8)}</span>
                        <span>{o.reason}</span>
                      </li>
                    ))}
                  </ul>
                  <Link href="/admin/orders">Voir les commandes →</Link>
                </>
              )}
            </div>
          )}
          <p>
            Prix catalogue et coûts d’achat actuels × quantités. L’écart inclut les changements de prix. Les
            retours sont exclus des ventes. Les champs de dépenses et remboursements vides comptent pour zéro. Incluez vos frais fixes dans les autres charges.
          </p>
          <div className={styles.fields}>
            {field('delivery', 'TND / livraison (8 par défaut)')}
            {field('back', 'TND / retour (3 par défaut)')}
            {field('refunds', 'Remboursé sur livrés · TND')}
            {field('expenses', 'Autres charges · TND')}
          </div>
        </section>
        <section>
          <h2>
            <Truck /> Commandes et retours
          </h2>
          <select className={styles.period} aria-label="Période du taux de retour" value={selectedWeek}
            onChange={event => setSelectedWeek(event.target.value)}>
            <option value="">Mois entier</option>
            {d.weeks.map(week => <option key={week.first_day} value={week.first_day}>
              Du {week.first_day.slice(-2)} au {week.last_day.slice(-2)}
            </option>)}
          </select>
          <div className={styles.outcomes} aria-live="polite">
            <div
              className={styles.ring}
              style={{
                background: resolved
                  ? `conic-gradient(#bb573e ${(100 * period.returned) / resolved}%, #18725e 0)`
                  : '#ddd',
              }}
            >
              <strong>{rate(period.returned, resolved)}</strong>
            </div>
            <div>
              <b>{period.delivered} livrées</b>
              <br />
              <span>{period.returned} retours</span>
              <p>Valeur retournée · {money(period.lost)}</p>
              <p>Frais de retour · {money(period.returned * Number(inputs.back || 3))}</p>
            </div>
          </div>
          <h3>Autres statuts du mois</h3>
          {Object.entries(d.states ?? {})
            .filter(([name]) => !['Livrée', 'Retour'].includes(name))
            .map(([name, n]) => (
              <Row key={name} label={name}>
                {n}
              </Row>
            ))}
          <h3>Suivi par semaine</h3>
          <div className={styles.scroll}>
            <table>
              <thead>
                <tr>
                  <th>Jours</th>
                  <th>Commandes</th>
                  <th>Livrées</th>
                  <th>Retours</th>
                  <th>Taux</th>
                  <th>Ventes livrées</th>
                </tr>
              </thead>
              <tbody>
                {d.weeks.map((w) => (
                  <tr key={w.first_day}>
                    <td>
                      {w.first_day.slice(-2)}–{w.last_day.slice(-2)}
                    </td>
                    <td>{w.orders}</td>
                    <td>{w.delivered}</td>
                    <td>{w.returned}</td>
                    <td>{rate(w.returned, w.returned + w.delivered)}</td>
                    <td>
                      {money(w.sales)}
                      <i style={{ width: (100 * w.sales) / maxSales + '%' }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Retours ÷ (livraisons + retours), y compris les retours en transfert. Semaines du lundi au
            dimanche, limitées au mois.
          </p>
          <h3>Stock actuel · 6 priorités</h3>
          {d.stock?.map((p, i) => (
            <Row key={i} label={p.title}>
              {p.stock <= 0 ? 'Compteur à 0' : p.stock + ' en stock'}
            </Row>
          )) ?? <p>Aucun produit à 5 unités ou moins.</p>}
          <Link href="/admin/products">Gérer le stock →</Link>
        </section>
        <section>
          <h2>
            <Users /> Clients et villes
          </h2>
          <Row label="Acheteurs identifiés">{d.buyers}</Row>
          <Row label="Première livraison">{d.buyers - d.returning}</Row>
          <Row label="Déjà clients avant le mois">{d.returning}</Row>
          <Row label="Taux de réachat">{rate(d.repeat, d.buyers)}</Row>
          <p>
            Par téléphone sur 8 chiffres. Réachat si au moins deux commandes livrées dans le mois ou une
            livraison antérieure.
          </p>
          <h3>Villes par volume</h3>
          {d.cities?.map((c) => (
            <Row key={c.city} label={c.city}>
              {c.n} commandes · {c.returns} retours
            </Row>
          )) ?? <p>Aucune commande.</p>}
          <div className={styles.fields}>{field('hours', 'Délai moyen de livraison saisi · h')}</div>
        </section>
        <section>
          <h2>
            <Megaphone /> Acquisition
          </h2>
          <Row label="Assistant IA · ventes livrées">{money(d.assistant)}</Row>
          <Row label="Autres ventes livrées non attribuées">
            {money(sales === null ? null : sales - d.assistant)}
          </Row>
          <Row label="Conversion des visites">
            {inputs.conversions ? rate(Number(inputs.conversions), Number(inputs.visits)) : '—'}
          </Row>
          <div className={styles.fields}>
            {field('visits', 'Visites web')}
            {field('conversions', 'Visites avec achat')}
          </div>
          <h3>Canaux et campagnes</h3>
          {inputs.campaigns.map((item, index) => {
            function change(name: keyof typeof campaign, value: string) {
              update({
                ...inputs,
                campaigns: inputs.campaigns.map((row, i) => (i === index ? { ...row, [name]: value } : row)),
              });
            }
            return (
              <div key={index} className={styles.campaign}>
                <div className={styles.fields}>
                  <label>
                    Canal / campagne
                    <input
                      value={item.name}
                      placeholder="Meta"
                      onChange={(e) => change('name', e.target.value)}
                    />
                  </label>
                  {(['spend', 'revenue'] as const).map((id) => (
                    <label key={id}>
                      {id === 'spend' ? 'Dépense' : 'CA attribué'} · TND
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={item[id]}
                        onChange={(e) => {
                          if (e.target.validity.valid || !e.target.value) change(id, e.target.value);
                        }}
                      />
                    </label>
                  ))}
                </div>
                <Row label="ROAS">
                  {Number(item.spend) > 0 && item.revenue
                    ? (Number(item.revenue) / Number(item.spend)).toFixed(2) + ' ×'
                    : '—'}
                </Row>
                {inputs.campaigns.length > 1 && (
                  <button
                    onClick={() =>
                      update({ ...inputs, campaigns: inputs.campaigns.filter((_, i) => i !== index) })
                    }
                  >
                    Retirer la ligne
                  </button>
                )}
              </div>
            );
          })}
          <button onClick={() => update({ ...inputs, campaigns: [...inputs.campaigns, campaign] })}>
            + Ajouter une campagne
          </button>
          <p>
            Visites, délais et campagnes à saisir depuis vos rapports. Seules les dépenses sont déduites de la
            marge. Le CA attribué sert au ROAS.
          </p>
        </section>
        <section>
          <h2>Produits · top 8</h2>
          <div className={styles.scroll}>
            <table>
              <thead>
                <tr>
                  <th>Article</th>
                  <th>Livrés</th>
                  <th>Retours</th>
                  <th>Marge brute</th>
                </tr>
              </thead>
              <tbody>
                {d.products?.map((p, i) => (
                  <tr key={i}>
                    <td>{p.title}</td>
                    <td>{p.units}</td>
                    <td>{p.returns}</td>
                    <td>{money(p.margin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Prix vendu enregistré moins coût actuel, avant transport, remboursements et publicité. Un tiret
            indique un calcul indisponible.
          </p>
        </section>
        <section>
          <h2>Dernières commandes</h2>
          {d.recent?.map((o) => (
            <Row
              key={o.id}
              label={
                <>
                  {o.day.slice(-2)} · {o.customer_name}
                  <small>
                    {' '}
                    #{o.id.slice(0, 8)} · {o.state}
                  </small>
                </>
              }
            >
              {money(o.amount)}
            </Row>
          )) ?? <p>Aucune commande.</p>}
          <Link href="/admin/orders">Voir les commandes →</Link>
        </section>
      </div>
      </fieldset>
    </>
  );
}

export default function AdminDashboardPage() {
  const [month, setMonth] = useState(currentMonth);
  const [dirty, setDirty] = useState(false);
  function canLeave() {
    if (dirty && !window.confirm('Abandonner les modifications non enregistrées ?')) return false;
    setDirty(false);
    return true;
  }
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  async function syncMonth() {
    if (syncing || dirty) return;
    setSyncing(true);
    let updated = 0;
    let unmatched = 0;
    const issues = { missing: 0, invalid: 0, conflicts: 0 };
    let cursor = '';
    try {
      do {
        setSyncMessage('Vérification Cosmos… ' + (updated + unmatched) + ' colis traités');
        const params = new URLSearchParams({ month, force: '1' });
        if (cursor) params.set('after', cursor);
        const response = await fetch('/api/cosmos/sync?' + params, { method: 'POST' });
        const batch = await response.json();
        if (!response.ok || !batch.ok) throw new Error();
        updated += batch.updatedCount;
        unmatched += batch.unmatched;
        issues.missing += batch.issues.missing;
        issues.invalid += batch.issues.invalid;
        issues.conflicts += batch.issues.conflicts;
        cursor = batch.next;
      } while (cursor);
      setSyncMessage(`Cosmos · ${updated} statuts vérifiés. ${syncWarning(issues)}`);
    } catch {
      setSyncMessage('Synchronisation incomplète. Vérifiez la connexion à Cosmos et le jeton du transporteur.');
    } finally {
      setSyncing(false);
      setRefresh(n => n + 1);
    }
  }
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setData(null);
    fetch('/api/orders/stats?month=' + month, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) setData(result.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [month, refresh]);
  return (
    <main className={styles.page}>
      <header>
        <div>
          <h1>Tableau de bord</h1>
          <p>Commandes créées en heure de Tunis · Statuts actuels, archives incluses</p>
        </div>
        <div className={styles.controls}>
          <input
            type="month"
            disabled={syncing}
            aria-label="Mois du rapport"
            value={month}
            onChange={(e) => {
              if (e.target.value && canLeave()) { setSyncMessage(''); setMonth(e.target.value); }
            }}
          />
          {!!data?.awaiting_sync && <button disabled={syncing || dirty} onClick={syncMonth}>
            <Truck size={16} /> Synchroniser Cosmos
          </button>}
          <button disabled={syncing} onClick={() => { if (canLeave()) setRefresh((n) => n + 1); }}>
            <RefreshCw size={16} /> Actualiser
          </button>
        </div>
      </header>
      {syncMessage && <p role="status">{syncMessage}</p>}
      {failed ? (
        <p role="alert">Chargement impossible. Cliquez sur Actualiser pour réessayer.</p>
      ) : data?.month === month ? (
        <div inert={syncing}><Dashboard key={month} data={data} setDirty={setDirty} /></div>
      ) : (
        <p role="status">Chargement du bilan…</p>
      )}
    </main>
  );
}
