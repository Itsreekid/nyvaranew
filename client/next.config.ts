import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Integration tests build into a separate folder so they never touch a dev/prod build.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  compress: true, // Enable gzip/brotli compression
  
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'vkrgfqjsixjsieqzykcx.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      {
        // Cloudflare R2 public development URL
        protocol: 'https',
        hostname: 'pub-96ecbfcde03642529999eddf062d31f5.r2.dev',
        pathname: '/**',
      },
      {
        // Cloudflare R2 / CDN custom domain (production)
        protocol: 'https',
        hostname: 'assets.nyvara.com',
        pathname: '/**',
      },
    ],
    // Image optimization settings
    formats: ['image/avif', 'image/webp'], // Modern formats
    deviceSizes: [320, 420, 640, 768, 1024, 1280, 1536],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    // Uploaded photos get a unique file name and never change, so keep each converted
    // size for 31 days (server and browser). A changed /public image needs a new name.
    minimumCacheTTL: 2678400,
  },

  experimental: {
    optimizePackageImports: ['lucide-react'], // Tree-shake unused icons
  },

  // HTTP Caching headers
  async headers() {
    return [
      // Products: NEVER cache — pagination and sorting depend on query params
      {
        source: '/api/products',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate' },
        ],
      },
      // Products single item: also no cache
      {
        source: '/api/products/:id*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate' },
        ],
      },
      {
        source: '/api/categories',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' }, // 1 day
        ],
      },
      // Cache images for 1 year (they have content-based URLs)
      {
        source: '/storage/v1/object/public/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }, // 1 year
        ],
      },
      // Security headers for all routes
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Content-Security-Policy',
            value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://connect.facebook.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https://vkrgfqjsixjsieqzykcx.supabase.co https://pub-96ecbfcde03642529999eddf062d31f5.r2.dev https://assets.nyvara.com https://*.facebook.com https://*.facebook.net https://*.fbcdn.net; font-src 'self' https://fonts.gstatic.com; connect-src 'self' http://localhost:* ws://localhost:* https://*.supabase.co wss://*.supabase.co https://vkrgfqjsixjsieqzykcx.supabase.co wss://vkrgfqjsixjsieqzykcx.supabase.co https://pub-96ecbfcde03642529999eddf062d31f5.r2.dev https://*.r2.cloudflarestorage.com https://assets.nyvara.com https://*.facebook.com https://*.facebook.net https://*.fbcdn.net https://*.run.app https://*.on.aws; frame-src 'self' https://*.facebook.com;"
          }
        ],
      },
      // ── Meta catalog feed: MUST come LAST to override the global /:path* security
      //    headers above. Meta's bot needs open CORS and no COOP/CSP restrictions.
      {
        source: '/api/meta/feed',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET, OPTIONS' },
          { key: 'X-Robots-Tag', value: 'noindex' },
          // Override the global security headers that block Meta's crawler
          { key: 'Cross-Origin-Opener-Policy', value: 'unsafe-none' },
          { key: 'Content-Security-Policy', value: '' },
          { key: 'X-Frame-Options', value: '' },
        ],
      },
    ];
  },

  // No rewrites needed — removed no-op /api/* → /api/* rule that added overhead
};

export default nextConfig;
