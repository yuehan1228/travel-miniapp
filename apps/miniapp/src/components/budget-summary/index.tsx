import { Text, View } from '@tarojs/components';
import type { BudgetSummary } from '@travel-miniapp/schemas';
import './index.scss';

export interface BudgetSummaryCardProps {
  budget: BudgetSummary;
  peopleCount?: number;
}

export function BudgetSummaryCard({ budget, peopleCount = 1 }: BudgetSummaryCardProps) {
  if (!budget) return null;

  const perPerson = budget.perPersonEstimatedCny ?? Math.round(budget.totalEstimatedCny / Math.max(1, peopleCount));

  return (
    <View className="budget-summary-card">
      <View className="budget-header">
        <Text className="budget-title">💰 预估预算与费用参考</Text>
        <Text className="budget-subtitle">仅供行程规划参考，实际以现场消费为准</Text>
      </View>

      {/* Overview stats */}
      <View className="budget-stats-row">
        <View className="budget-stat-box">
          <Text className="stat-label">预估总费用</Text>
          <Text className="stat-amount">¥{budget.totalEstimatedCny}</Text>
        </View>

        <View className="budget-stat-box budget-stat-box--sub">
          <Text className="stat-label">人均参考 ({peopleCount}人出行)</Text>
          <Text className="stat-amount stat-amount--sub">¥{perPerson}</Text>
        </View>
      </View>

      {/* Category breakdown */}
      {budget.categories && budget.categories.length > 0 && (
        <View className="budget-categories-list">
          <Text className="categories-title">分类预估明细</Text>
          {budget.categories.map((cat, idx) => (
            <View key={idx} className="category-row">
              <View className="category-left">
                <Text className="category-name">{cat.category}</Text>
                {cat.description && (
                  <Text className="category-desc">{cat.description}</Text>
                )}
              </View>
              <Text className="category-cost">¥{cat.estimatedCostCny}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Notes / Notices */}
      {budget.notes && budget.notes.length > 0 && (
        <View className="budget-notes-box">
          {budget.notes.map((note, idx) => (
            <View key={idx} className="note-row">
              <Text className="note-dot">ℹ️</Text>
              <Text className="note-text">{note}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

