import type { BudgetSummary } from '@travel-miniapp/schemas';

export function calculatePerPersonBudget(budget: BudgetSummary, peopleCount = 1): number {
  if (budget.perPersonEstimatedCny !== undefined && budget.perPersonEstimatedCny !== null) {
    return budget.perPersonEstimatedCny;
  }
  return Math.round(budget.totalEstimatedCny / Math.max(1, peopleCount));
}

