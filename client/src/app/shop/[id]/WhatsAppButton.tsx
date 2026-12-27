import { MessageCircle } from 'lucide-react';
import type { Product } from '@/types';
import styles from './product.module.css';

/** Shop WhatsApp number: country code + number, digits only. */
const WHATSAPP_NUMBER = '21658095226';

export default function WhatsAppButton({ product, label }: { product: Product; label: string }) {
  const message = `Bonjour, j'ai une question sur : ${product.title ?? 'ce produit'}\nhttps://nyvara.net/shop/${product.id}`;
  return (
    <a
      className={styles.whatsapp}
      href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      <MessageCircle size={16} aria-hidden /> {label}
    </a>
  );
}
