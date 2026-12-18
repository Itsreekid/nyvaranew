/** Cosmos courier API settings (server-only). The base URL can be overridden for tests/staging. */
export const COSMOS_BASE = (process.env.COSMOS_API_BASE_URL || 'https://api.cosmos.tn/api/v1').replace(/\/+$/, '');
export const cosmosToken = () => process.env.COSMOS_API_TOKEN ?? '';

/** Basic sanity check before a client-supplied barcode is forwarded (always URL-encode it too). */
export const isPlausibleBarcode = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128;
