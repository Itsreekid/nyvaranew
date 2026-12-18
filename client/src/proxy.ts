import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getSessionByToken, LEGACY_SESSION_COOKIE, SESSION_COOKIE } from '@/lib/auth/session-core';

// Next.js 16 "proxy" (formerly middleware). It runs on the Node.js runtime.
// This only decides which admin PAGES to show. Every API route and server
// action enforces authorization itself (see src/lib/auth).

// Admin pages only the 'admin' role may open (matches the AdminShell navigation).
const ADMIN_ONLY_PAGES = ['/admin/products', '/admin/categories', '/admin/employees',
  '/admin/homepage', '/admin/catalog-ad', '/admin/trending', '/admin/ai'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const isLoginRoute = pathname === '/admin/login';

  let response = NextResponse.next();

  if (isAdminRoute) {
    const session = await getSessionByToken(request.cookies.get(SESSION_COOKIE)?.value);

    if (!session) {
      if (!isLoginRoute) response = NextResponse.redirect(new URL('/admin/login', request.url));
      // Drop stale or forged cookies so they are not resent.
      if (request.cookies.has(SESSION_COOKIE)) response.cookies.delete(SESSION_COOKIE);
    } else if (isLoginRoute) {
      response = NextResponse.redirect(new URL(session.role === 'admin' ? '/admin' : '/admin/orders', request.url));
    } else if (session.role !== 'admin') {
      const isDashboard = pathname === '/admin';
      if (isDashboard || ADMIN_ONLY_PAGES.some(p => pathname === p || pathname.startsWith(p + '/'))) {
        response = NextResponse.redirect(new URL('/admin/orders', request.url));
      }
    }
    // The pre-S0 role cookie carries no authority any more. Delete it.
    if (request.cookies.has(LEGACY_SESSION_COOKIE)) response.cookies.delete(LEGACY_SESSION_COOKIE);
  }

  // Set first-party guest tracking cookie (unchanged behavior)
  if (!request.cookies.has('nyvara_guest_id')) {
    const guestId = crypto.randomUUID();
    response.cookies.set('nyvara_guest_id', guestId, {
      path: '/',
      maxAge: 60 * 60 * 24 * 365, // 1 Year
      sameSite: 'lax',
      httpOnly: false, // For client-side Meta Pixel SDK
    });
  }

  return response;
}

export const config = {
  // Exclude static assets, Next.js internals, and public API feeds from the proxy.
  // /api/meta/feed must be reachable by Meta's crawler without auth or cookie logic.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/meta/).*)'],
};
