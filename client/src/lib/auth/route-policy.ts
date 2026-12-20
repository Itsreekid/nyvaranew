/**
 * Authorization classification of EVERY route handler and server action.
 *
 * This is the single source of truth used by the security tests
 * (tests/security/*.test.mjs). A new route or HTTP method without an entry here
 * makes the tests fail. A protected entry whose handler does not call the
 * matching guard (authorize(STAFF) / authorize(ADMIN_ONLY) / authorizeAction)
 * also fails.
 *
 * Classes:
 *  - public:   anonymous storefront use, returns only non-sensitive or capability-scoped data
 *  - staff:    any authenticated staff session (role admin OR employee)
 *  - admin:    role admin only
 *  - webhook:  external caller authenticated by signature (none yet, reserved for Meta)
 *  - internal: never reachable (none: disabled endpoints are admin + 410)
 *
 * Customer-authenticated: there are no customer accounts. Customer-scoped data
 * is protected by unguessable capabilities (order UUID for /track, browser
 * device id for the wishlist), documented per entry.
 */
// Pure data module (no imports) so tests can load it with Node type-stripping.

export type AccessClass = 'public' | 'staff' | 'admin' | 'webhook' | 'internal';

export const ROUTE_POLICY: Record<string, Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', AccessClass>>> = {
  '/api/products':                 { GET: 'public', POST: 'admin' },               // GET: allow-listed fields. cost_price only for admins
  '/api/products/[id]':            { GET: 'public', POST: 'public', PATCH: 'admin', DELETE: 'admin' }, // POST = cart availability check
  '/api/products/[id]/images':     { GET: 'public', POST: 'admin' },
  '/api/products/gallery-batch':   { POST: 'public' },                             // image URLs only
  '/api/categories':               { GET: 'public', POST: 'admin', PATCH: 'admin' },
  '/api/categories/[id]':          { PATCH: 'admin', DELETE: 'admin' },
  '/api/homepage-settings':        { GET: 'public', PUT: 'admin', PATCH: 'admin' },
  '/api/orders':                   { GET: 'staff', POST: 'public', PATCH: 'staff' }, // POST: checkout. Staff manual-order mode requires a session
  '/api/orders/[orderId]':         { GET: 'public' },                              // capability: random order UUID → tracking stage only
  '/api/orders/check-new':         { GET: 'staff' },
  '/api/orders/phone-history':     { POST: 'staff' },
  '/api/orders/stats':             { GET: 'admin', PUT: 'admin' },
  '/api/order-items':              { POST: 'staff', PATCH: 'staff', DELETE: 'staff' },
  '/api/cosmos/orders':            { GET: 'staff', POST: 'staff', DELETE: 'staff' },
  '/api/cosmos/sync':              { POST: 'staff' },
  '/api/cosmos/labels':            { GET: 'staff' },
  '/api/admin/cosmos-dispatch':    { POST: 'staff' },
  '/api/admin/bulk-analyze':       { GET: 'admin', POST: 'admin' },                // retired (410)
  '/api/admin/fix-ai-quiz':        { GET: 'admin' },                               // retired (410)
  '/api/analyze-glasses':          { POST: 'admin' },                              // spends Gemini quota
  '/api/upload-url':               { POST: 'admin' },
  '/api/upload-image':             { POST: 'admin' },
  '/api/delete-image':             { POST: 'admin' },
  '/api/trending':                 { GET: 'admin' },
  '/api/trending/tag':             { POST: 'admin' },
  '/api/tracking/stats':           { POST: 'public' },                             // anonymous view/cart counters
  '/api/wishlist':                 { GET: 'public', POST: 'public' },              // capability: browser device id
  '/api/meta/events':              { POST: 'public' },                             // browser → Conversions API relay
  '/api/meta/feed':                { GET: 'public' },                              // catalog feed for Meta crawler
  // AI Sales Center (v1: local engine + AI Lab). All admin only.
  '/api/ai/lab/conversations':               { GET: 'admin', POST: 'admin' },
  '/api/ai/lab/conversations/[id]':          { GET: 'admin', PATCH: 'admin', DELETE: 'admin' },
  '/api/ai/lab/conversations/[id]/messages': { POST: 'admin' },
  '/api/ai/lab/attachments/[id]':            { GET: 'admin' },
  '/api/ai/settings':                        { GET: 'admin', PUT: 'admin' },
  '/api/ai/examples':                        { GET: 'admin', POST: 'admin' },
  '/api/ai/examples/[id]':                   { PATCH: 'admin', DELETE: 'admin' },
  '/api/ai/usage':                           { GET: 'admin' },
  '/api/ai/vision-index':                    { GET: 'admin', POST: 'admin' },
  '/api/ai/models':                          { GET: 'admin' },
  '/api/ai/vocabulary':                      { GET: 'admin', POST: 'admin' },
  '/api/ai/vocabulary/[id]':                 { PATCH: 'admin', DELETE: 'admin' },
  '/api/ai/order-drafts':                    { GET: 'admin' },
  '/api/ai/order-drafts/[id]':               { POST: 'admin' },
  '/api/ai/channels':                        { GET: 'admin' },
  '/api/ai/channels/[id]':                   { PATCH: 'admin', DELETE: 'admin' },
  '/api/ai/inbox':                           { GET: 'admin' },
  '/api/ai/inbox/[id]':                      { GET: 'admin', PATCH: 'admin', POST: 'admin' },
  '/api/ai/meta/connect':                    { GET: 'admin' },
  '/api/ai/meta/callback':                   { GET: 'admin' },
  // Meta calls this: GET = verify-token handshake, POST = X-Hub-Signature-256 (verifyMetaSignature) before any work.
  '/api/ai/webhooks/meta':                   { GET: 'webhook', POST: 'webhook' },
};

/** Server actions in src/app/admin/actions.ts */
export const ACTION_POLICY: Record<string, AccessClass> = {
  loginAction: 'public',             // rate limited
  logoutAction: 'public',            // revokes only the caller's own session
  getEmployeesAction: 'admin',
  addEmployeeAction: 'admin',
  removeEmployeeAction: 'admin',
  deleteProductImageAction: 'admin',
};

/** Admin pages employees may not open (the proxy redirects them. The APIs enforce it independently). */
export const ADMIN_ONLY_PAGES = ['/admin', '/admin/products', '/admin/categories', '/admin/employees',
  '/admin/homepage', '/admin/catalog-ad', '/admin/trending', '/admin/ai'];
export const STAFF_PAGES = ['/admin/orders', '/admin/preparation'];
