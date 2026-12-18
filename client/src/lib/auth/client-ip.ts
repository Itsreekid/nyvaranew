/**
 * Client IP for throttling/rate limiting.
 * Behind Coolify/Traefik the proxy APPENDS the real peer address to
 * X-Forwarded-For, so the LAST entry is trustworthy and earlier ones are
 * client-controlled. Set TRUSTED_CLIENT_IP_HEADER (e.g. cf-connecting-ip)
 * only when a CDN in front of Traefik provides the client IP.
 */
export function clientIpFrom(headers: Headers): string | null {
  const configured = process.env.TRUSTED_CLIENT_IP_HEADER?.toLowerCase();
  if (configured) return headers.get(configured)?.split(',').pop()?.trim() || null;
  return headers.get('x-forwarded-for')?.split(',').pop()?.trim() || headers.get('x-real-ip') || null;
}
