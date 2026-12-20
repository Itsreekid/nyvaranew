export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production'
    && process.env.COSMOS_API_TOKEN && process.env.DATABASE_URL) {
    const { startCosmosPolling } = await import('./lib/cosmos-sync');
    startCosmosPolling();
  }
}
