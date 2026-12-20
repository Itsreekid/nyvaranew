import { CircleCheck, RotateCcw, Truck } from 'lucide-react';
import { returnStatuses, shipmentStatus } from '@/lib/shipment-status';
import type { Order } from '@/types';
import styles from '@/app/admin/orders/orders.module.css';

const labels = new Map([
  ['pending', 'En attente'], ['confirmed', 'Confirmée'], ['packed', 'Emballée'],
  ['to-be-picked', 'À ramasser'], ['in-depot', 'Au dépôt'], ['in-transfer', 'En transfert'],
  ['shipped', 'Expédiée'], ['in-delivery', 'En livraison'], ['to-be-verified', 'À vérifier'],
  ['delivered', 'Livrée'], ['return-stock', 'Retour au dépôt'], ['received-return', 'Retour reçu'],
  ['return-in-transfer', 'Retour en cours'], ['final-return', 'Retour final'], ['returned', 'Retournée'],
  ['refused', 'Refusée'], ['rejected', 'Refusée'], ['cancelled', 'Annulée'],
]);

export default function ShipmentLabel({ order }: { order: Order & { call_status?: string } }) {
  const barcode = order.cosmos_barcode?.trim();
  const status = shipmentStatus(order.cosmos_status);
  const delivered = status === 'delivered';
  const returned = returnStatuses.has(status) || status === 'cancelled';
  const Icon = delivered ? CircleCheck : returned ? RotateCcw : Truck;
  const tone = delivered ? styles.shipmentDone : returned ? styles.shipmentReturn : styles.shipmentActive;
  if (!barcode && !['confirmed', 'packed'].includes(order.call_status ?? '')) return null;
  const badge = (
    <span className={`${styles.shipment} ${tone}`}>
      <Icon size={14} aria-hidden="true" />
      {barcode ? labels.get(status) ?? order.cosmos_status : 'À envoyer à Cosmos'}
    </span>
  );
  return barcode ? (
    <a className={styles.tracking} href={`/track/${order.id}`} target="_blank" rel="noopener noreferrer">
      {badge}
      <small>Cosmos · {barcode}</small>
    </a>
  ) : badge;
}
