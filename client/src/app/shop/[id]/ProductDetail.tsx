'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { getTranslation } from '@/locales/dictionary';
import { Check, Heart, ShoppingBag, ArrowLeft, Truck, RotateCcw, ShieldCheck, Minus, Plus, CheckCircle2, Sun, Eye, Zap } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import ProductCard from '@/components/shop/ProductCard';
import type { Product, ColorOption } from '@/types';
import { getColorsAvailableFirst, getColorPhoto, getImageColors, getProductColors, getProductGallery, getPurchasableColor, getMaxQuantity, isColorImageSoldOut, isProductOutOfStock } from '@/lib/product-availability';
import { formatDiscount, formatTND, getShownBadge, getShownFeatures, isAllowedClaim } from '@/lib/product-display';
import Toast from '@/components/ui/Toast';
import WhatsAppButton from './WhatsAppButton';
import styles from './product.module.css';
import { fbEvent } from '@/components/analytics/FacebookPixel';

const FEATURE_ICONS = { uv400: Sun, polarized: Eye, antiGlare: Zap, antiScratch: ShieldCheck };

interface GalleryImage { id: string; image_url: string; }
interface Props {
  product: Product;
  gallery: GalleryImage[];
  related: Product[];
  initialColorId?: string;
}

const SLIDE_INTERVAL = 3500;

export default function ProductDetail({ product, gallery, related, initialColorId }: Props) {
  const router = useRouter();
  const { language } = useLanguage();
  const t = (path: string) => getTranslation(language, path);
  const { addItems, isInCart }                             = useCart();
  const { addToWishlist, removeFromWishlist, isWishlisted } = useWishlist();

  const wishlisted = isWishlisted(product.id);

  // ── Meta Pixel: ViewContent (once per product page load) ─────────────
  const viewContentFired = useRef(false);
  useEffect(() => {
    if (viewContentFired.current) return;
    viewContentFired.current = true;

    fbEvent.viewContent({
      content_ids:      [String(product.id)],
      content_name:     product.title ?? '',
      value:            Number(product.final_price ?? product.price ?? 0),
      content_type:     'product',
      content_category: product.categories?.name ?? undefined,
    });

    // ── Trending: log page view ─────────────────────────────────────────
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(
        '/api/tracking/stats',
        JSON.stringify({ product_id: product.id, event: 'view' })
      );
    }
  }, [product.id, product.title, product.final_price, product.price, product.categories?.name]);

  const hasDiscount     = product.discount != null && product.discount > 0;
  const discountedPrice = hasDiscount && product.price != null
    ? Math.round(product.price * (1 - product.discount! / 100))
    : null;

  const safeColorOptions = getColorsAvailableFirst(getProductColors(product.color_options));
  const linkedColor = safeColorOptions.find(color => color.id === initialColorId);
  // The first available color is selected on arrival, so the customer can order in one tap.
  const defaultColor = safeColorOptions.find(color => getPurchasableColor(safeColorOptions, color.id)) ?? null;
  const initialColor = linkedColor ?? defaultColor;
  const inStockBool = !isProductOutOfStock(product, safeColorOptions);
  const hasQuantityBreaks = Boolean(product.quantity_breaks?.length);

  // Parse features (newline-separated)
  const featuresList = product.features
    ? product.features.split('\n').map(f => f.trim()).filter(f => f && isAllowedClaim(product, f))
    : [];
  const confirmedFeatures = getShownFeatures(product);
  const badge = getShownBadge(product.badge);
  const genderLabel = product.gender && { homme: t('product.genderMen'), femme: t('product.genderWomen'), unisex: t('product.genderUnisex'), enfant: null }[product.gender];

  // Parse specs
  const specEntries = product.specs
    ? Object.entries(product.specs).filter(([key, value]) => isAllowedClaim(product, `${key} ${value}`))
    : [];

  // Colors — support multiple selections for bundles
  const [selectedColors, setSelectedColors] = useState<(ColorOption | null)[]>([initialColor]);
  const [qty, setQty] = useState(1);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Initialize/resize selectedColors when qty changes
  useEffect(() => {
    setSelectedColors(prev => {
      const next = [...prev];
      const slots = hasQuantityBreaks ? qty : 1;
      if (next.length > slots) return next.slice(0, slots);
      while (next.length < slots) next.push(next[0]);
      return next;
    });
  }, [qty, hasQuantityBreaks]);

  const mainImage = product.image_url || null;
  const galleryPhotos = getProductGallery(mainImage, safeColorOptions, gallery.map(image => image.image_url), !inStockBool);
  // Photo chosen in admin, ignored if it was deleted since.
  const firstPhoto = product.first_image_url && galleryPhotos.includes(product.first_image_url) ? product.first_image_url : null;
  const allImages = firstPhoto ? [firstPhoto, ...galleryPhotos.filter(src => src !== firstPhoto)] : galleryPhotos;
  const imageIndexForColor = (color: ColorOption) =>
    Math.max(0, allImages.indexOf(getColorPhoto(color, mainImage) ?? ''));

  const [activePhoto, setActivePhoto] = useState<string | null>(null);
  const activeIdx = activePhoto && allImages.includes(activePhoto)
    ? allImages.indexOf(activePhoto)
    // A link to another color (catalog ads) opens on that color. Otherwise the chosen first photo wins.
    : initialColor && (!firstPhoto || initialColor.id !== defaultColor?.id) ? imageIndexForColor(initialColor) : 0;
  const [isPaused, setIsPaused] = useState(false);
  const [autoPlayStopped, setAutoPlayStopped] = useState(safeColorOptions.length > 0); // photos follow the selected color
  const [isZoomed, setIsZoomed] = useState(false);
  const imageWrapRef = useRef<HTMLDivElement>(null);
  const activeImage = allImages[activeIdx] ?? null;
  const imageColors = getImageColors(activeImage, mainImage, safeColorOptions);
  const imageSoldOut = isColorImageSoldOut(imageColors);
  const availableColor = inStockBool ? safeColorOptions.find(color => color.isAvailable !== false) : undefined;
  const currentColors = selectedColors.map(selection =>
    safeColorOptions.find(color => color.id === selection?.id) ?? null
  );
  const selectedSoldOut = selectedColors.some((selection, index) =>
    selection !== null && (currentColors[index] === null || currentColors[index]?.isAvailable === false)
  );
  const canPurchase = inStockBool && !selectedSoldOut;
  const inCart = isInCart(product.id, currentColors[0]?.id);
  const selectedStatus = currentColors.flatMap(color => color
    ? [`${color.name} — ${t(inStockBool && color.isAvailable !== false ? 'product.inStock' : 'product.outOfStock')}`]
    : []
  ).join(' · ');

  // Auto-slideshow
  useEffect(() => {
    if (allImages.length <= 1 || isPaused || autoPlayStopped) return;
    const id = setTimeout(() => {
      setActivePhoto(allImages[(activeIdx + 1) % allImages.length]);
    }, SLIDE_INTERVAL);
    return () => clearTimeout(id);
  }, [activeIdx, allImages, isPaused, autoPlayStopped]);

  // Cursor-point zoom
  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = imageWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--zoom-x', `${((e.clientX - rect.left) / rect.width)  * 100}%`);
    el.style.setProperty('--zoom-y', `${((e.clientY - rect.top)  / rect.height) * 100}%`);
  }, []);

  const handleMouseEnter = () => { setIsZoomed(true);  setIsPaused(true);  };
  const handleMouseLeave = () => {
    setIsZoomed(false); setIsPaused(false);
    imageWrapRef.current?.style.setProperty('--zoom-x', '50%');
    imageWrapRef.current?.style.setProperty('--zoom-y', '50%');
  };

  const showPhoto = (idx: number) => {
    setActivePhoto(allImages[idx] ?? null);
    setAutoPlayStopped(true);
  };

  const selectThumbnail = (index: number, color?: ColorOption) => {
    showPhoto(index);
    // Bundles have multiple color slots, so the customer chooses each one explicitly.
    if (color && inStockBool && !adding && (!hasQuantityBreaks || qty === 1)) {
      setSelectedColors([color]);
    }
  };

  // Phones: swipe the photo. Selects the color it shows, like the thumbnails.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const openPhoto = (idx: number) => {
    const owners = getImageColors(allImages[idx], mainImage, safeColorOptions);
    selectThumbnail(idx, owners.length === 1 ? getPurchasableColor(safeColorOptions, owners[0].id) : undefined);
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || allImages.length < 2) return;
    const dx = e.changedTouches[0].clientX - start.x;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(e.changedTouches[0].clientY - start.y)) return;
    openPhoto((activeIdx + (dx < 0 ? 1 : -1) + allImages.length) % allImages.length);
  };

  const selectColor = (color: ColorOption, index = 0) => {
    if (adding) return;
    setSelectedColors(previous => previous.map((selection, slot) => slot === index ? color : selection));
    showPhoto(imageIndexForColor(color));
  };

  const addSelectedColors = async () => {
    if (adding || !canPurchase) return false;
    const colors = Array.from({ length: qty }, (_, index) => currentColors[hasQuantityBreaks ? index : 0] ?? null);
    setAdding(true);
    const issue = await addItems(product, colors);
    setAdding(false);
    if (issue) {
      setToastMessage(t(issue === 'network' ? 'product.checkStockError' : 'product.outOfStock'));
      router.refresh();
      return false;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  };

  const handleAddToCart = async () => {
    if (!await addSelectedColors()) return;
    fbEvent.addToCart({
      content_ids:  [String(product.id)],
      content_name: product.title ?? '',
      value:        Number((discountedPrice ?? product.final_price ?? product.price ?? 0) * qty),
      content_type: 'product',
    });
    // ── Trending: log add-to-cart ─────────────────────────────────────
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(
        '/api/tracking/stats',
        JSON.stringify({ product_id: product.id, event: 'cart' })
      );
    }
    setQty(1);
  };

  // Direct checkout: add to cart then jump straight to checkout form
  const handleBuyNow = async () => {
    if (!await addSelectedColors()) return;
    fbEvent.addToCart({
      content_ids:  [String(product.id)],
      content_name: product.title ?? '',
      value:        (discountedPrice ?? product.final_price ?? product.price ?? 0) * qty,
      content_type: 'product',
    });
    // ── Trending: log add-to-cart (Buy Now also counts as a cart event) ──
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(
        '/api/tracking/stats',
        JSON.stringify({ product_id: product.id, event: 'cart' })
      );
    }
    router.push('/cart?checkout=true');
  };

  const handleWishlist = () => {
    if (wishlisted) {
      removeFromWishlist(product.id);
    } else {
      addToWishlist(product);
      fbEvent.addToWishlist({
        content_ids:  [String(product.id)],
        content_name: product.title ?? '',
        value:        Number(discountedPrice ?? product.final_price ?? product.price ?? 0),
      });
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>

        {/* ── Back ── */}
        <Link href="/shop" className={styles.back}>
          <ArrowLeft size={14} /> {t('common.backToShop')}
        </Link>

        {toastMessage && (
          <div style={{ position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)', zIndex: 9999 }}>
            <Toast message={toastMessage} type="error" onClose={() => setToastMessage(null)} />
          </div>
        )}

        {/* ══════════ MOBILE HEADER ══════════ */}
        <div className={styles.mobileHeader}>
          {badge && <div className={styles.heroBadge}>{badge}</div>}
          <div className={styles.metaRow}>
            {product.categories?.name && <span className={styles.category}>{product.categories.name}</span>}
          </div>
          <h1 className={styles.title}>{product.title ?? 'Sunglasses'}</h1>
        </div>

        {/* ══════════ HERO ══════════ */}
        <div className={styles.hero}>

          {/* LEFT — Gallery */}
          <div className={styles.imageSticky}>
            <div className={styles.gallery}>
            <div
              ref={imageWrapRef}
              className={`${styles.imageWrap} ${isZoomed ? styles.imageZoomed : ''}`}
              onMouseMove={handleMouseMove}
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              onTouchStart={e => { touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
              onTouchEnd={handleTouchEnd}
              style={{ '--zoom-x': '50%', '--zoom-y': '50%' } as React.CSSProperties}
            >
              {hasDiscount && (
                <div className={styles.discountBadge}>-{formatDiscount(product.discount!)}%</div>
              )}
              {activeImage ? (
                <>
                  <Image
                    key={activeImage}
                    src={activeImage}
                    alt={product.title ?? 'Sunglasses'}
                    fill
                    className={`${styles.image} ${imageSoldOut ? styles.soldOutImage : ''}`}
                    sizes="(max-width: 768px) 100vw, 50vw"
                    preload={activePhoto === null}
                    fetchPriority="high"
                  />
                  {(imageSoldOut || !inStockBool) && (
                    <div className={styles.outOfStockOverlay}>
                      {t('product.outOfStock')}
                    </div>
                  )}
                </>
              ) : (
                <div className={styles.placeholder}>NYVARA</div>
              )}
            </div>

            {/* Dots */}
            {allImages.length > 1 && (
              <div className={styles.dots}>
                {allImages.map((_, idx) => (
                  <button
                    key={idx}
                    className={`${styles.dot} ${idx === activeIdx ? styles.dotActive : ''}`}
                    onClick={() => openPhoto(idx)}
                    aria-label={`Photo ${idx + 1}`}
                  />
                ))}
              </div>
            )}
            </div>

            {imageSoldOut && (
              <div className={styles.imageStockMessage} aria-live="polite">
                <span>{imageColors.length === 1
                  ? `${t('product.photoColor')} ${imageColors[0].name} — ${t('product.unavailable')}`
                  : t('product.outOfStock')}</span>
                {availableColor && (
                  <button type="button" onClick={() => selectColor(availableColor,
                    Math.max(0, currentColors.findIndex(color => color?.isAvailable === false))
                  )}>{t('product.viewColor')} {availableColor.name}</button>
                )}
              </div>
            )}

            {/* Thumbnails */}
            {allImages.length > 1 && (
              <div className={styles.thumbnails}>
                {allImages.map((src, idx) => {
                  const owners = getImageColors(src, mainImage, safeColorOptions);
                  const outOfStock = isColorImageSoldOut(owners);
                  const color = owners.length === 1 ? owners[0] : undefined;
                  return (
                    <button
                      key={src + idx}
                      className={`${styles.thumb} ${idx === activeIdx ? styles.thumbActive : ''}`}
                      onClick={() => openPhoto(idx)}
                      aria-label={`Photo ${idx + 1}${outOfStock ? ` — ${t('product.soldOutPhoto')}` : color ? ` — ${color.name}` : ''}`}
                      aria-pressed={idx === activeIdx}
                    >
                      <Image src={src} alt="" fill className={`${styles.thumbImg} ${outOfStock ? styles.soldOutThumb : ''}`} sizes="80px" loading="lazy" />
                      {outOfStock && <span className={styles.thumbStockLabel}>{t('product.soldOutPhoto')}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT — Buy box */}
          <div className={styles.buyBox}>
            <div className={styles.desktopHeader}>
              {/* Badge + meta */}
              {badge && <div className={styles.heroBadge}>{badge}</div>}
              <div className={styles.metaRow}>
                {product.categories?.name && <span className={styles.category}>{product.categories.name}</span>}
                {genderLabel && <span className={styles.genderPill}>{genderLabel}</span>}
              </div>

              {/* Title */}
              <h1 className={styles.title}>{product.title ?? 'Sunglasses'}</h1>

              <hr className={styles.divider} />
            </div>

            {/* Price */}
            <div className={styles.priceBlock}>
              {hasDiscount ? (
                <div className={styles.priceRow}>
                  <span className={styles.price}>{formatTND(discountedPrice)}</span>
                  <span className={styles.originalPrice}>{formatTND(product.price)}</span>
                  <span className={styles.saveBadge}>{t('product.save')} {formatDiscount(product.discount!)}%</span>
                </div>
              ) : (
                <span className={styles.priceNormal}>{formatTND(product.price)}</span>
              )}
              <WhatsAppButton product={product} label={t('product.questionWhatsApp')} />
            </div>

            {/* Delivery promise, right under the price */}
            <ul className={styles.promise}>
              <li className={styles.promiseGold}><Check size={18} strokeWidth={3} aria-hidden /> {t('product.freeDeliveryTunisia')}</li>
              <li><Check size={18} strokeWidth={3} aria-hidden /> {t('product.cashOnDelivery')}</li>
            </ul>
            <p className={styles.arabicLine} lang="ar" dir="rtl">توصيل مجاني لكامل تونس · تخلّص كي توصلك</p>

            {/* Color Selector — Mobile Only */}
            {(!hasQuantityBreaks || qty === 1) && safeColorOptions.length > 0 && (
              <div className={`${styles.colorSelector} ${styles.mobileColorSelector}`}>
                <p className={styles.colorLabel} >{t('product.color')} <strong>{selectedColors[0]?.name || t('product.chooseColor')}</strong></p>
                <div className={`${styles.colorList}`}>
                  {safeColorOptions.map(co => (
                    <button
                      key={co.id}
                      aria-label={`${co.name} — ${t(co.isAvailable === false ? 'product.outOfStock' : 'product.inStock')}`}
                      className={`${styles.colorCircle} ${selectedColors[0]?.id === co.id ? styles.colorCircleActive : ''} ${co.isAvailable === false ? styles.colorDisabled : ''}`}
                      onClick={() => selectColor(co)}
                      style={co.hex2 ? { background: `linear-gradient(135deg, ${co.hex1} 50%, ${co.hex2} 50%)`, width: '36px', height: '36px' } : { background: co.hex1, width: '36px', height: '36px' }}
                      aria-pressed={selectedColors[0]?.id === co.id}
                      title={co.name}
                    />
                  ))}
                </div>
              </div>
            )}

            <hr className={styles.divider} />

            {/* Stock */}
            {(!inStockBool || safeColorOptions.length === 0) && (
              <div className={inStockBool ? styles.inStock : styles.outOfStock}>
                {inStockBool ? <><CheckCircle2 size={16} /> {t('product.inStock')}</> : t('product.outOfStock')}
              </div>
            )}

            {/* Feature bullets */}
            {featuresList.length > 0 && (
              <ul className={styles.featuresList}>
                {featuresList.map((f, i) => (
                  <li key={i} className={styles.featureItem}>
                    <CheckCircle2 size={15} className={styles.featureIcon} />
                    {f}
                  </li>
                ))}
              </ul>
            )}

            <hr className={styles.divider} />

            {/* Quantity Breaks (Offres de quantité) */}
            {product.quantity_breaks && product.quantity_breaks.length > 0 && inStockBool && (
              <div className={styles.qbreaksContainer}>
                <p className={styles.qbreaksTitle}>{t('product.specialOffers')}</p>
                <div className={styles.qbreaksList}>
                  {/* Option 1: Standard */}
                  <div 
                    className={`${styles.qbreakItem} ${qty === 1 ? styles.qbreakActive : ''}`}
                    onClick={() => setQty(1)}
                  >
                    <div className={styles.qbreakRadio}>
                      <div className={styles.qbreakRadioInner} />
                    </div>
                    <div className={styles.qbreakInfo}>
                      <span className={styles.qbreakQty}>1 {t('product.unit')}</span>
                      <span className={styles.qbreakPrice}>{formatTND(discountedPrice || product.price)}</span>
                    </div>
                    <span className={styles.qbreakLabel}>{t('product.standardPrice')}</span>
                  </div>

                  {/* Options: Breaks */}
                  {product.quantity_breaks.map((qb, idx) => (
                    <div 
                      key={idx}
                      className={`${styles.qbreakItem} ${qty === qb.min_qty ? styles.qbreakActive : ''}`}
                      onClick={() => { if (!adding) setQty(qb.min_qty); }}
                    >
                      <div className={styles.qbreakRadio}>
                        <div className={styles.qbreakRadioInner} />
                      </div>
                      <div className={styles.qbreakInfo}>
                        <span className={styles.qbreakQty}>{qb.min_qty} {t('product.units')}</span>
                        <span className={styles.qbreakTotal}>{formatTND(qb.total_price)}</span>
                        
                        {/* Multi-color selection INSIDE the card when active */}
                        {qty === qb.min_qty && safeColorOptions.length > 0 && (
                          <div className={styles.qbreakColors}>
                            {Array.from({ length: qb.min_qty }).map((_, uIdx) => (
                              <div key={uIdx} className={styles.qbreakColorRow}>
                                <span className={styles.qbreakColorLabel}>{t('product.pair')} {uIdx + 1} :</span>
                                <div className={styles.colorListSmall}>
                                  {safeColorOptions.map(co => (
                                    <button
                                      key={co.id}
                                      type="button"
                                      aria-label={`${co.name} — ${t(co.isAvailable === false ? 'product.outOfStock' : 'product.inStock')}`}
                                      className={`${styles.colorCircleSmall} ${selectedColors[uIdx]?.id === co.id ? styles.colorCircleSmallActive : ''} ${co.isAvailable === false ? styles.colorDisabled : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        selectColor(co, uIdx);
                                      }}
                                      style={co.hex2 ? { background: `linear-gradient(135deg, ${co.hex1} 50%, ${co.hex2} 50%)` } : { background: co.hex1 }}
                                      aria-pressed={selectedColors[uIdx]?.id === co.id}
                                      title={co.name}
                                    />
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {qb.label && <span className={styles.qbreakPromoBadge}>{qb.label}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Selection des couleurs après l'offre — Desktop Only */}
            {(!hasQuantityBreaks || qty === 1) && safeColorOptions.length > 0 && (
              <div className={`${styles.colorSelector} ${styles.desktopColorSelector}`}>
                <p className={styles.colorLabel}>{t('product.color')} <strong>{selectedColors[0]?.name || t('product.chooseColor')}</strong></p>
                <div className={`${styles.colorList}`}>
                  {safeColorOptions.map(co => (
                    <button
                      key={co.id}
                      aria-label={`${co.name} — ${t(co.isAvailable === false ? 'product.outOfStock' : 'product.inStock')}`}
                      className={`${styles.colorCircle} ${selectedColors[0]?.id === co.id ? styles.colorCircleActive : ''} ${co.isAvailable === false ? styles.colorDisabled : ''}`}
                      onClick={() => selectColor(co)}
                      style={co.hex2 ? { background: `linear-gradient(135deg, ${co.hex1} 50%, ${co.hex2} 50%)` } : { background: co.hex1 }}
                      aria-pressed={selectedColors[0]?.id === co.id}
                      title={co.name}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Quantity Selector (Show only if no breaks) */}
            {inStockBool && (!product.quantity_breaks || product.quantity_breaks.length === 0) && (
              <div className={styles.qtyRow}>
                <span className={styles.qtyLabel}>{t('product.qty')}</span>
                <div className={styles.qtyControl}>
                  <button className={styles.qtyBtn} disabled={adding} onClick={() => setQty(q => Math.max(1, q - 1))}>
                    <Minus size={14} />
                  </button>
                  <span className={styles.qtyValue}>{qty}</span>
                  <button className={styles.qtyBtn} disabled={adding} onClick={() => setQty(q => Math.min(getMaxQuantity(product, safeColorOptions), q + 1))}>
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}

            <div className={styles.actions}>
              {selectedStatus && (
                <p className={canPurchase ? styles.inStock : styles.outOfStock} aria-live="polite">
                  {t('product.color')} {selectedStatus}
                </p>
              )}
              {/* Primary CTA — jump straight to checkout */}
              <button
                className={styles.buyNowBtn}
                onClick={handleBuyNow}
                disabled={!canPurchase || adding}
              >
                {selectedColors[0] && (
                  <div style={{
                    width: 16, height: 16, borderRadius: '50%',
                    background: selectedColors[0].hex2 ? `linear-gradient(135deg, ${selectedColors[0].hex1} 50%, ${selectedColors[0].hex2} 50%)` : selectedColors[0].hex1,
                    border: '2px solid rgba(255,255,255,0.4)',
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.1)'
                  }} />
                )}
                <ShoppingBag size={18} />
                {t('product.buyNow')}
              </button>

              {/* Secondary — add to cart only */}
              <button
                className={`${styles.addBtn} ${inCart ? styles.addBtnIn : ''}`}
                onClick={handleAddToCart}
                disabled={!canPurchase || adding}
              >
                {inCart ? t('product.addedToCart') : t('product.addToCart')}
              </button>

              <button
                className={`${styles.wishBtn} ${wishlisted ? styles.wishBtnActive : ''}`}
                onClick={handleWishlist}
              >
                <Heart size={16} fill={wishlisted ? 'currentColor' : 'none'} />
                {wishlisted ? t('product.removeFromWishlist') : t('product.addToWishlist')}
              </button>
            </div>

            {/* Trust badges */}
            <div className={styles.trustRow}>
              <div className={styles.trustItem}>
                <Truck size={16} className={styles.trustIcon} />
                <div>
                  <p className={styles.trustTitle}>{t('product.freeDelivery')}</p>
                  <p className={styles.trustSub}>{t('product.allTunisia')}</p>
                </div>
              </div>
              <div className={styles.trustItem}>
                <RotateCcw size={16} className={styles.trustIcon} />
                <div>
                  <p className={styles.trustTitle}>{t('product.returns')}</p>
                  <p className={styles.trustSub}>{t('product.satisfaction')}</p>
                </div>
              </div>
              <div className={styles.trustItem}>
                <ShieldCheck size={16} className={styles.trustIcon} />
                <div>
                  <p className={styles.trustTitle}>{t('product.cashOnDelivery')}</p>
                  <p className={styles.trustSub}>{t('product.homeDelivery')}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ══════════ PRODUCT HIGHLIGHTS STRIP ══════════ */}
        {/* Only features confirmed for this product in admin. */}
        {confirmedFeatures.length > 0 && (
          <div className={styles.highlightStrip}>
            {confirmedFeatures.map(feature => {
              const Icon = FEATURE_ICONS[feature];
              return (
                <div key={feature} className={styles.highlightItem}>
                  <div className={styles.highlightIcon}><Icon size={22} /></div>
                  <p className={styles.highlightLabel}>{t(`product.${feature}`)}</p>
                </div>
              );
            })}
          </div>
        )}

        {/* ══════════ DESCRIPTION + SPECS ══════════ */}
        {(product.description || specEntries.length > 0) && (
          <div className={styles.detailsSection}>
            {product.description && (
              <div className={styles.descCard}>
                <h2 className={styles.sectionTitle}>{t('product.descriptionTitle')}</h2>
                <p className={styles.descText}>{product.description}</p>
              </div>
            )}
            {specEntries.length > 0 && (
              <div className={styles.specsCard}>
                <h2 className={styles.sectionTitle}>{t('product.specsTitle')}</h2>
                <table className={styles.specsTable}>
                  <tbody>
                    {specEntries.map(([key, val]) => (
                      <tr key={key} className={styles.specRow}>
                        <td className={styles.specKey}>{key}</td>
                        <td className={styles.specVal}>{val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ══════════ RELATED PRODUCTS ══════════ */}
        {related.length > 0 && (
          <div className={styles.relatedSection}>
            <h2 className={styles.sectionTitle}>{t('product.relatedTitle')}</h2>
            <div className={styles.relatedGrid}>
              {related.map(p => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        )}

        {/* ══════════ MOBILE STICKY BOTTOM CTA ══════════ */}
        {/* Hidden on desktop (CSS), replaces actions on mobile */}
        <div className={styles.mobileCta}>
          <button
            className={styles.mobileBuyBtn}
            onClick={handleBuyNow}
            disabled={!canPurchase || adding}
          >
            {canPurchase ? (
              <>
                <span>{t('product.order')} · {t('product.cashOnDelivery')}</span>
                <span className={styles.mobileBuyArabic} lang="ar" dir="rtl">اطلب توّا وخلّص كي توصلك</span>
              </>
            ) : t('product.outOfStock')}
          </button>
        </div>

      </div>
    </div>
  );
}
