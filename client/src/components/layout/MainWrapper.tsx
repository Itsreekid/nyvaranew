'use client';

import { usePathname } from 'next/navigation';

/** No page transition: the photo, title and price must be visible at once, also when coming from the shop. */
export default function MainWrapper({ children }: { children: React.ReactNode }) {
  const isAdmin = usePathname().startsWith('/admin');

  return (
    <main style={{ paddingTop: isAdmin ? '0' : 'calc(var(--nav-height) + var(--announce-h, 0px))', flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </main>
  );
}
