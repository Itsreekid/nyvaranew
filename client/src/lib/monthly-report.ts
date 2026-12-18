export const defaults = { delivery: '8', back: '3', refunds: '', visits: '', conversions: '', hours: '', expenses: '' };
export const campaign = { name: '', spend: '', revenue: '' };
export type Inputs = typeof defaults & { campaigns: (typeof campaign)[] };

function numeric(value: unknown, integer = false) {
  if (typeof value !== 'string' || value.length > 20) return false;
  if (!value) return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 999999999 &&
    (integer ? Number.isInteger(n) : Math.abs(n * 1000 - Math.round(n * 1000)) < 0.0002);
}

export function validInputs(value: unknown): value is Inputs {
  if (!value || typeof value !== 'object') return false;
  const data = value as Inputs;
  const keys = Object.keys(defaults) as (keyof typeof defaults)[];
  return Object.keys(data).length === keys.length + 1 &&
    keys.every(key => numeric(data[key], key === 'visits' || key === 'conversions')) &&
    Array.isArray(data.campaigns) && data.campaigns.length > 0 && data.campaigns.length <= 100 &&
    data.campaigns.every(row => row && Object.keys(row).length === 3 &&
      typeof row.name === 'string' && row.name.length <= 200 &&
      numeric(row.spend) && numeric(row.revenue));
}
