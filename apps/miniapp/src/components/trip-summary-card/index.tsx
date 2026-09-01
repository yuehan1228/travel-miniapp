import { Text, View } from '@tarojs/components';
import type { TripStatus, TripSummary } from '@travel-miniapp/schemas';
import { PREFERENCE_LABELS } from '../preference-selector/index.tsx';
import './index.scss';

export interface TripSummaryCardProps {
  trip: TripSummary;
  onClick?: (trip: TripSummary) => void;
  onToggleFavorite?: (trip: TripSummary, e: any) => void;
  onDelete?: (trip: TripSummary, e: any) => void;
}

const STATUS_CONFIG: Record<TripStatus, { label: string; cls: string }> = {
  ready: { label: '攻略已生成', cls: 'status-tag--ready' },
  generating: { label: 'AI 生成中', cls: 'status-tag--generating' },
  queued: { label: '排队等待中', cls: 'status-tag--queued' },
  draft: { label: '草稿待生成', cls: 'status-tag--draft' },
  failed: { label: '生成未完成', cls: 'status-tag--failed' }
};

export function TripSummaryCard({ trip, onClick, onToggleFavorite, onDelete }: TripSummaryCardProps) {
  const statusCfg = STATUS_CONFIG[trip.status] || {
    label: trip.status,
    cls: 'status-tag--default'
  };

  const handleClick = () => {
    if (onClick) {
      onClick(trip);
    }
  };

  const handleFavoriteClick = (e: any) => {
    e.stopPropagation?.();
    if (onToggleFavorite) {
      onToggleFavorite(trip, e);
    }
  };

  const handleDeleteClick = (e: any) => {
    e.stopPropagation?.();
    if (onDelete) {
      onDelete(trip, e);
    }
  };

  return (
    <View className={`trip-summary-card trip-summary-card--${trip.status}`} onClick={handleClick}>
      <View className="card-top-row">
        <View className="card-dest-box">
          <Text className="card-dest-name">{trip.destinationName}</Text>
          {trip.isFavorite && (
            <Text className="card-favorite-star">⭐</Text>
          )}
          {trip.departureCity && (
            <Text className="card-dept-name">（从 {trip.departureCity} 出发）</Text>
          )}
        </View>
        <View className="card-top-actions">
          {onToggleFavorite && (
            <View
              className={`card-action-btn ${trip.isFavorite ? 'card-action-btn--fav-active' : ''}`}
              onClick={handleFavoriteClick}
            >
              <Text className="card-action-icon">{trip.isFavorite ? '★' : '☆'}</Text>
            </View>
          )}
          {onDelete && trip.status !== 'generating' && (
            <View className="card-action-btn card-action-btn--delete" onClick={handleDeleteClick}>
              <Text className="card-action-icon">🗑️</Text>
            </View>
          )}
          <View className={`status-tag ${statusCfg.cls}`}>
            <Text className="status-tag__text">{statusCfg.label}</Text>
          </View>
        </View>
      </View>

      <View className="card-date-row">
        <Text className="card-date-text">
          🗓️ {trip.startDate} 至 {trip.endDate} · {trip.peopleCount}人出行
        </Text>
      </View>

      {trip.preferences && trip.preferences.length > 0 && (
        <View className="card-tags-row">
          {trip.preferences.slice(0, 4).map((pref) => (
            <View key={pref} className="card-pref-pill">
              <Text className="card-pref-pill__text">{PREFERENCE_LABELS[pref] || pref}</Text>
            </View>
          ))}
          {trip.preferences.length > 4 && (
            <Text className="card-tags-more">+{trip.preferences.length - 4}</Text>
          )}
        </View>
      )}

      <View className="card-footer-row">
        {trip.budgetTotal !== null && trip.budgetTotal !== undefined ? (
          <Text className="card-budget-text">预估预算 ¥{trip.budgetTotal}</Text>
        ) : (
          <Text className="card-created-text">创建于 {trip.createdAt.slice(0, 10)}</Text>
        )}
        <Text className="card-arrow-link">
          {trip.status === 'generating' || trip.status === 'queued' ? '查看进度 ›' : '查看详情 ›'}
        </Text>
      </View>
    </View>
  );
}

