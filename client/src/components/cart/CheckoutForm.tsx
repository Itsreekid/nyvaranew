'use client';

import React, { useState, useEffect } from 'react';
import { useCart } from '@/context/CartContext';
import { useCreateOrder } from '@/hooks/useOrders';
import { Banknote, Loader2, Truck } from 'lucide-react';
import styles from './CheckoutForm.module.css';
import { fbEvent, trackPurchase } from '@/components/analytics/FacebookPixel';
import { buildPurchaseContents } from '@/lib/meta-purchase';
import { persistMetaIdentity } from '@/lib/meta-identity';
import { useLanguage } from '@/context/LanguageContext';
import { getTranslation } from '@/locales/dictionary';
import { CHECKOUT_GOVERNORATES } from '@/lib/governorates';
import { isValidCheckoutPhone, normalizePhoneInput, splitFullName } from '@/lib/validation/checkout';

// Shared with the server-side checkout validation (POST /api/orders).
const CITIES = CHECKOUT_GOVERNORATES;
// The shop only delivers in Tunisia, so the country is saved with the order but never asked.
const COUNTRY = 'Tunisie';

interface CheckoutFormProps {
  onSuccess: (orderId: string) => void;
  onStockConflict: (message: string) => void;
}

export default function CheckoutForm({ onSuccess, onStockConflict }: CheckoutFormProps) {
  const { items, total, clearCart } = useCart();
  const { createOrder, loading } = useCreateOrder();
  const { language } = useLanguage();
  const t = (path: string) => getTranslation(language, path);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const icEventId = React.useRef<string | null>(null);

  // Fire InitiateCheckout once when form mounts (user is in checkout)
  useEffect(() => {
    if (!icEventId.current) {
      icEventId.current = `ic-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    }
    const contents = buildPurchaseContents(items);
    fbEvent.initiateCheckout({
      value:     total,
      num_items: items.reduce((s, i) => s + i.quantity, 0),
      content_ids: items.map(i => String(i.product.id)),
      contents,
    }, icEventId.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [formData, setFormData] = useState({
    nom_complet: '',
    adresse: '',
    ville: '',
    telephone: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: name === 'telephone' ? normalizePhoneInput(value) : value }));
  };

const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault();
  if (isSubmitting) return;
  setIsSubmitting(true);
  const { firstName, lastName } = splitFullName(formData.nom_complet);

    if (!lastName || !formData.adresse.trim() || !formData.ville || !formData.telephone) {
      setErrorLocal(t('checkout.requiredError'));
      setIsSubmitting(false);
      return;
    }

    if (!isValidCheckoutPhone(formData.telephone)) {
      setErrorLocal(t('checkout.phoneError'));
      setIsSubmitting(false);
      return;
    }

    setErrorLocal(null);

    // ── Persist identity to localStorage before firing CAPI events ──────────
    // This is a fail-safe fallback. onBlur handlers will have already saved
    // most fields as the user typed; this covers fields not yet blurred.
    persistMetaIdentity({
      phone:     formData.telephone,
      firstName,
      lastName,
    });

    // Enrich InitiateCheckout with user data right before proceeding
    const formContents = buildPurchaseContents(items);
    fbEvent.initiateCheckout({
      value:     total,
      num_items: items.reduce((s, i) => s + i.quantity, 0),
      content_ids: items.map(i => String(i.product.id)),
      contents: formContents,
      email: '',
      phone: '216' + formData.telephone,
    }, icEventId.current || undefined);

    const payload = {
      customer_name: `${firstName} ${lastName}`.trim(),
      customer_email: '',
      phone: formData.telephone,
      city: formData.ville,
      postal_code: '',
      country: COUNTRY,
      address: formData.adresse,
      items: items.map(item => ({
        product_id: item.product.id,
        quantity: item.quantity,
        selected_color: item.selected_color,
      })),
    };

  const response = await createOrder(payload);
  const result = response.order;

  if (result) {
      const actualTotal = result.total_price ?? total;
      const contents = buildPurchaseContents(items);

      // Save user data for EMQ improvements
      localStorage.setItem('nyvara_user_phone', formData.telephone);

      // Fire Purchase on both client pixel + server CAPI for reliable attribution
      await trackPurchase({
        order_id:    String(result.id ?? Date.now()),
        value:       actualTotal,
        email:       '',
        phone:       formData.telephone,
        first_name:  firstName || undefined,
        last_name:   lastName,
        city:        formData.ville,
        country:     COUNTRY,
        content_ids: items.map(i => String(i.product.id)),
        contents,
        num_items:   items.reduce((s, i) => s + i.quantity, 0),
      });
    clearCart();
    onSuccess(result.id);
    setIsSubmitting(false);
  } else {
    if (response.stockConflict) onStockConflict(response.error);
    else setErrorLocal(response.error);
    setIsSubmitting(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      {/* SECTION: Livraison */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>{t('checkout.shippingInfoTitle')}</h3>
        
        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="checkout-name">{t('checkout.fullName')}</label>
          <input
            id="checkout-name"
            type="text"
            name="nom_complet"
            autoComplete="name"
            maxLength={120}
            className={styles.input}
            value={formData.nom_complet}
            onChange={handleChange}
            required
            onBlur={(e) => {
              if (e.target.value.trim()) persistMetaIdentity(splitFullName(e.target.value));
            }}
          />
        </div>

        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="checkout-phone">{t('checkout.phone')} <span className={styles.hint}>({t('checkout.phoneHint')})</span></label>
          <input
            id="checkout-phone"
            type="tel"
            inputMode="numeric"
            name="telephone"
            autoComplete="tel-national"
            pattern="[0-9]{8}"
            title={t('checkout.phoneError')}
            className={styles.input}
            value={formData.telephone}
            onChange={handleChange}
            required
            onBlur={(e) => {
              if (e.target.value.trim()) persistMetaIdentity({ phone: e.target.value });
            }}
          />
        </div>

        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="checkout-city">{t('checkout.governorate')}</label>
          <select
            id="checkout-city"
            name="ville"
            className={`${styles.input} ${styles.select}`}
            value={formData.ville}
            onChange={handleChange}
            required
          >
            <option value="" disabled>{t('checkout.governoratePlaceholder')}</option>
            {CITIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="checkout-address">{t('checkout.address')}</label>
          <input
            id="checkout-address"
            type="text"
            name="adresse"
            autoComplete="street-address"
            maxLength={500}
            className={styles.input}
            value={formData.adresse}
            onChange={handleChange}
            required
          />
        </div>
      </div>

      {/* SECTION: Mode d'expédition */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>
          <Truck size={18} style={{ display: 'inline', verticalAlign: '-2px', marginInlineEnd: '8px' }} />
          Mode d’expédition
        </div>
        <div className={styles.optionCard}>
          <div className={styles.optionLabel}>
            <span className={styles.optionTitle}>Standard</span>
          </div>
          <span className={styles.optionPrice}>Gratuit</span>
        </div>
      </div>

      {/* SECTION: Paiement */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>{t('checkout.paymentTitle')}</h3>

        <div className={styles.optionCard}>
          <div className={styles.optionLabel}>
            <span className={styles.optionTitle}>{t('checkout.codTitle')}</span>
            <span className={styles.infoText}>{t('checkout.codDesc')}</span>
          </div>
          <Banknote size={22} color="var(--color-gold)" aria-hidden />
        </div>
      </div>

      {errorLocal && <p role="alert" style={{ color: 'var(--color-error)', fontSize: '13px', textAlign: 'center' }}>{errorLocal}</p>}

      <button 
        type="submit" 
        className={styles.submitBtn}
        disabled={isSubmitting || loading}
      >
        {isSubmitting || loading ? (
          <span className={styles.loadingState}>
            <Loader2 className={styles.spinner} size={20} />
            {t('checkout.submitting')}
          </span>
        ) : (
          t('checkout.confirmOrderBtn')
        )}
      </button>

    </form>
  );
}
