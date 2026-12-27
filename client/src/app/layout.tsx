import type { Metadata } from 'next';
import { Cormorant_Garamond, Roboto, Cairo, El_Messiri } from 'next/font/google';
import './globals.css';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { CartProvider } from '@/context/CartContext';
import { WishlistProvider } from '@/context/WishlistContext';
import { LanguageProvider } from '@/context/LanguageContext';
import MainWrapper from '@/components/layout/MainWrapper';
import FacebookPixel from '@/components/analytics/FacebookPixel';
import { Suspense } from 'react';
import { getStorefrontState } from '@/lib/homepage-settings';
import { CampaignProvider } from '@/context/CampaignContext';
import AnnouncementBar from '@/components/campaign/AnnouncementBar';
import PackPopup from '@/components/campaign/PackPopup';

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-cormorant',
  preload: true,
  display: 'swap',
});

const roboto = Roboto({
  weight: ['300', '400', '500', '600', '700'],
  subsets: ['latin'],
  variable: '--font-roboto',
  preload: true,
  display: 'swap',
});

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  variable: '--font-cairo',
  preload: false, // Arabic is opt-in: do not make every French visitor download it first
  display: 'swap',
});

// Short Arabic delivery lines on the product page, shown in both languages.
const messiri = El_Messiri({
  subsets: ['arabic'],
  variable: '--font-messiri',
  preload: false,
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Nyvara — Accessoires de Luxe Tunisie',
    template: '%s | Nyvara',
  },
  description:
    'Découvrez des accessoires de luxe uniques conçus pour la Tunisie. Nyvara — là où l\'élégance rencontre le style de vie méditerranéen.',
  keywords: ['accessoires de luxe', 'Tunisie', 'bijoux', 'bagues', 'lunettes de soleil', 'TND', 'Nyvara'],
  authors: [{ name: 'Nyvara' }],
  openGraph: {
    title:       'Nyvara — Accessoires de Luxe Tunisie',
    description: 'Accessoires de luxe uniques et élégants pour le marché tunisien.',
    type:        'website',
    locale:      'fr_TN',
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Seasonal storefront theme (admin → Accueil → Thème). Rendered on the server, so the
  // page never flashes the default theme and the season follows every page and navigation.
  // The live campaign (admin → Campagne & Pack) drives the top bar, the pack popup and pack highlights.
  const { theme, campaign } = await getStorefrontState();
  return (
    <html lang="fr" className={`${cormorant.variable} ${roboto.variable} ${cairo.variable} ${messiri.variable}`} data-season={theme === 'winter' ? 'winter' : undefined} data-announce={campaign?.announce ? '' : undefined} suppressHydrationWarning>
      <head>
        <link rel="dns-prefetch" href="https://connect.facebook.net" />
        <FacebookPixel />
      </head>
      <body>
        <LanguageProvider>
          <CampaignProvider campaign={campaign}>
          <CartProvider>
            <WishlistProvider>
              <AnnouncementBar />
              <Navbar />
              <MainWrapper>
                {children}
              </MainWrapper>
              <Footer />
              <Suspense fallback={null}><PackPopup /></Suspense>
            </WishlistProvider>
          </CartProvider>
          </CampaignProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}