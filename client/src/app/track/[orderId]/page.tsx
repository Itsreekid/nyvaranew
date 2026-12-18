'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Hourglass, CheckCircle2, Package, Truck, Home } from 'lucide-react';
import Link from 'next/link';
import styles from './TrackOrder.module.css';

interface OrderData {
  id: string;
  customer_name: string;
  cosmos_status: string;
  cosmos_barcode: string | null;
}

// 5 Stages Definition
const STAGES = [
  {
    id: 'stage-1',
    label: 'En attente',
    icon: Hourglass,
    desc: 'Nous allons vous appeler pour confirmer votre commande avant de la traiter.',
  },
  {
    id: 'stage-2',
    label: 'Confirmée',
    icon: CheckCircle2,
    desc: 'Commande confirmée. Envoi en cours vers notre centre logistique.',
  },
  {
    id: 'stage-3',
    label: 'En préparation',
    icon: Package,
    desc: "Votre commande est en cours d'emballage et de préparation.",
  },
  {
    id: 'stage-4',
    label: 'Expédiée',
    icon: Truck,
    desc: 'Votre commande a quitté notre entrepôt et est en route.',
  },
  {
    id: 'stage-5',
    label: 'Livrée',
    icon: Home,
    desc: 'Votre commande a été livrée avec succès à votre adresse.',
  },
];

export default function TrackOrderPage() {
  const params = useParams();
  const orderId = params.orderId as string;

  const [order, setOrder] = useState<OrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [stale, setStale] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await fetch('/api/orders/' + encodeURIComponent(orderId), {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (res.status === 404) {
          setOrder(null);
          setError('Commande introuvable.');
          return;
        }
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (controller.signal.aborted) return;
        setOrder(json.data);
        setStale(json.stale);
        setError(null);
      } catch {
        if (!controller.signal.aborted) {
          setStale(true);
          setError('Suivi temporairement indisponible. Réessayez dans quelques instants.');
        }
      } finally {
        pending = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    setLoading(true);
    setOrder(null);
    void refresh();
    const timer = window.setInterval(refresh, 125000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [orderId]);

  if (loading) {
    return (
      <div className={styles.page}>
        <div className={styles.inner} style={{ textAlign: 'center' }}>
          Chargement des informations de suivi...
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className={styles.page}>
        <div className={styles.inner} style={{ textAlign: 'center' }}>
          <h1 className={styles.title}>Erreur</h1>
          <p className={styles.orderInfo}>{error}</p>
          <Link href="/shop" className={styles.returnBtn}>
            Retour à la boutique
          </Link>
        </div>
      </div>
    );
  }

  const status = order.cosmos_status?.trim().toLowerCase() || 'pending';
  const courierLabels: Record<string, string> = {
    'to-be-picked': 'En attente de ramassage',
    'in-depot': 'Au dépôt Cosmos',
    'in-transfer': 'En transfert entre dépôts',
    'in-delivery': 'En cours de livraison',
    'return-in-transfer': 'Retour en cours',
    'received-return': 'Retour reçu',
    'final-return': 'Retour finalisé',
    'return-stock': 'Retour au dépôt',
  };
  const returned = [
    'return-stock',
    'received-return',
    'return-in-transfer',
    'final-return',
    'returned',
    'retourné',
    'refused',
    'rejected',
  ].includes(status);
  const exception = returned
    ? 'Retour du colis'
    : status === 'cancelled'
      ? 'Commande annulée'
      : status === 'to-be-verified'
        ? 'Vérification en cours'
        : null;
  let currentLevel = order.cosmos_barcode || status === 'confirmed' ? 2 : 1;
  if (['delivered', 'livré'].includes(status)) currentLevel = 5;
  else if (
    ['in-delivery', 'in-transfer', 'in-depot', 'au dépôt', 'shipped', 'tentative 1', 'tentative 2'].includes(
      status,
    )
  )
    currentLevel = 4;
  else if (['packed', 'to-be-picked', 'emballé'].includes(status)) currentLevel = 3;

  // Calculate percentage for the progress line fill
  // 5 stages = 4 segments. If level = 1, fill is 0%. If level = 3, fill is 50% (2 segments out of 4).
  const fillPercentage = ((currentLevel - 1) / (STAGES.length - 1)) * 100;

  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <h1 className={styles.title}>Suivi de commande</h1>

        <div className={styles.orderInfo}>
          Numéro de suivi :{' '}
          <strong>{order.cosmos_barcode || `NYV-${order.id.slice(0, 8).toUpperCase()}`}</strong>
          <br />
          Affiché pour : <strong>{order.customer_name}</strong>
        </div>

        <div className={styles.trackContainer}>
          {stale && <p role="status">Mise à jour indisponible. Dernier état enregistré.</p>}
          {!exception && (
            <div
              className={styles.progressWrapper}
              style={{ '--fill-percent': `${fillPercentage}%` } as React.CSSProperties}
            >
              {/* Desktop Horizontal Line / Mobile Vertical Line */}
              <div className={styles.progressLineBg} />
              <div className={styles.progressLineFill} />

              {/* Stages */}
              {STAGES.map((stage, index) => {
                const level = index + 1;
                const isCompleted = level < currentLevel;
                const isActive = level === currentLevel;
                const Icon = stage.icon;

                return (
                  <div
                    key={stage.id}
                    className={`${styles.stage} ${isCompleted ? styles.completed : ''} ${isActive ? styles.active : ''}`}
                  >
                    <div className={styles.dot}>
                      <Icon size={20} strokeWidth={isActive || isCompleted ? 2.5 : 2} />
                    </div>
                    <div className={styles.stageText}>{stage.label}</div>
                  </div>
                );
              })}
            </div>
          )}
          <div className={styles.statusMessage} aria-live="polite">
            <div className={styles.statusLabel}>État actuel</div>
            <h2 className={styles.statusTitle}>{courierLabels[status] || exception || STAGES[currentLevel - 1].label}</h2>
            <p className={styles.statusDesc}>
              {exception ? 'Contactez Nyvara pour plus de détails.' : STAGES[currentLevel - 1].desc}
            </p>
          </div>
        </div>

        <div className={styles.actionRow}>
          <Link href="/shop" className={styles.returnBtn}>
            Retour à la boutique
          </Link>
        </div>
      </div>
    </div>
  );
}
