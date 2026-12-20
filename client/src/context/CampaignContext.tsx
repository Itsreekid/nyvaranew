'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import type { LiveCampaign } from '@/lib/campaign';

const CampaignContext = createContext<LiveCampaign | null>(null);

/** The live campaign, read once per request by the root layout (see getStorefrontState). */
export function CampaignProvider({ campaign, children }: { campaign: LiveCampaign | null; children: React.ReactNode }) {
  return <CampaignContext.Provider value={campaign}>{children}</CampaignContext.Provider>;
}

export const useCampaign = () => useContext(CampaignContext);

/**
 * Remaining time until `endsAt`, ticking every second. null before the first client render
 * (so server and client markup match) and when there is no end date.
 */
export function useCountdown(endsAt: string | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!endsAt) { setLeft(null); return; }
    const end = Date.parse(endsAt);
    const tick = () => setLeft(Math.max(0, end - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);
  if (left === null) return null;
  const seconds = Math.floor(left / 1000);
  return {
    done: left <= 0,
    days: Math.floor(seconds / 86_400),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
  };
}

export const pad2 = (value: number) => String(value).padStart(2, '0');

/** "23:59:49", or "2j 04:12:09" / "2 ي 04:12:09" when more than a day is left. */
export function formatCountdown(left: NonNullable<ReturnType<typeof useCountdown>>, fr: boolean) {
  const clock = `${pad2(left.hours)}:${pad2(left.minutes)}:${pad2(left.seconds)}`;
  return left.days > 0 ? `${left.days}${fr ? 'j' : ' ي'} ${clock}` : clock;
}
