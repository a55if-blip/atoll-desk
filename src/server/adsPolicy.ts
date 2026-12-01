/**
 * Atoll Desk advertising guardrails. These are policy defaults, not provider-side
 * budget enforcement: provider adapters remain read-only until a separately
 * approved, tested control plane exists.
 */
export const ADS_DAILY_BUDGET_CAP_USD = 15;
export const ADS_ALLOWED_BIDDING_STRATEGY = 'MAXIMIZE_CONVERSIONS' as const;

export type AdsAutomationChange =
  | 'bid_optimization'
  | 'budget'
  | 'keyword'
  | 'targeting'
  | 'ad_copy'
  | 'asset'
  | 'campaign_status'
  | 'auto_apply_recommendation'
  | 'campaign_creation';

export function classifyAdsAutomationChange(change: AdsAutomationChange): 'allowed' | 'approval_required' {
  return change === 'bid_optimization' ? 'allowed' : 'approval_required';
}

export function evaluatePropertyDailySpend(spendUsd: number): {
  spendUsd: number;
  remainingUsd: number;
  capReached: boolean;
  overCapUsd: number;
} {
  const safeSpend = Number.isFinite(spendUsd) ? Math.max(0, spendUsd) : 0;
  const roundedSpend = Math.round(safeSpend * 100) / 100;
  return {
    spendUsd: roundedSpend,
    remainingUsd: Math.max(0, Math.round((ADS_DAILY_BUDGET_CAP_USD - roundedSpend) * 100) / 100),
    capReached: roundedSpend >= ADS_DAILY_BUDGET_CAP_USD,
    overCapUsd: Math.max(0, Math.round((roundedSpend - ADS_DAILY_BUDGET_CAP_USD) * 100) / 100),
  };
}
