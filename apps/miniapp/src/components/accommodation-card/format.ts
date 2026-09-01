import type { BudgetTier } from '@travel-miniapp/schemas';

export const BUDGET_TIER_LABELS: Record<BudgetTier, { label: string; cls: string }> = {
  economy: { label: '经济实惠', cls: 'tier-tag--economy' },
  comfort: { label: '舒适优选', cls: 'tier-tag--comfort' },
  luxury: { label: '品质奢华', cls: 'tier-tag--luxury' },
  unspecified: { label: '推荐商圈', cls: 'tier-tag--default' }
};

