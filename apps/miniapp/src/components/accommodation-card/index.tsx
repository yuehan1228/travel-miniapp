import { Text, View } from '@tarojs/components';
import type { AccommodationSuggestion, BudgetTier } from '@travel-miniapp/schemas';
import './index.scss';

export interface AccommodationCardProps {
  suggestions: AccommodationSuggestion[];
}

const BUDGET_TIER_LABELS: Record<BudgetTier, { label: string; cls: string }> = {
  economy: { label: '经济实惠', cls: 'tier-tag--economy' },
  comfort: { label: '舒适优选', cls: 'tier-tag--comfort' },
  luxury: { label: '品质奢华', cls: 'tier-tag--luxury' },
  unspecified: { label: '推荐商圈', cls: 'tier-tag--default' }
};

export function AccommodationCard({ suggestions }: AccommodationCardProps) {
  if (!suggestions || suggestions.length === 0) return null;

  return (
    <View className="accommodation-card-container">
      <View className="accommodation-header">
        <Text className="accommodation-title">🏨 住宿区域建议</Text>
        <Text className="accommodation-subtitle">推荐便利商圈与区域，具体酒店按需自订</Text>
      </View>

      <View className="accommodation-list">
        {suggestions.map((item, idx) => {
          const tier = item.budgetTier ? BUDGET_TIER_LABELS[item.budgetTier] : null;

          return (
            <View key={idx} className="acc-item-card">
              <View className="acc-item-top">
                <Text className="acc-area-name">{item.areaName}</Text>
                {tier && (
                  <View className={`tier-tag ${tier.cls}`}>
                    <Text className="tier-tag__text">{tier.label}</Text>
                  </View>
                )}
              </View>

              <Text className="acc-reason">{item.recommendedReason}</Text>

              <View className="acc-meta-grid">
                {item.anchorPoi && (
                  <View className="acc-meta-row">
                    <Text className="acc-meta-label">📍 周边地标：</Text>
                    <Text className="acc-meta-value">{item.anchorPoi}</Text>
                  </View>
                )}
                {item.targetCrowd && (
                  <View className="acc-meta-row">
                    <Text className="acc-meta-label">👥 适合人群：</Text>
                    <Text className="acc-meta-value">{item.targetCrowd}</Text>
                  </View>
                )}
                {item.transportNote && (
                  <View className="acc-meta-row">
                    <Text className="acc-meta-label">🚇 交通出行：</Text>
                    <Text className="acc-meta-value">{item.transportNote}</Text>
                  </View>
                )}
              </View>
            </View>
          );
        })}
      </View>

      <View className="acc-notice-footer">
        <Text className="acc-notice-text">
          💡 提示：本程序仅提供游玩便利区域参考，不提供酒店实时库存或代订服务。
        </Text>
      </View>
    </View>
  );
}

