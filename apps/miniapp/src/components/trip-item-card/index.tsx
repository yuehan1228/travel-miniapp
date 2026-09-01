import { Text, View } from '@tarojs/components';
import type { TripItem, TripItemType, TransportMode } from '@travel-miniapp/schemas';
import { formatDistance } from './format.ts';
import './index.scss';

export { formatDistance };

export interface TripItemCardProps {
  item: TripItem;
  isLast?: boolean;
  onItemClick?: (item: TripItem) => void;
  onReplaceClick?: (item: TripItem) => void;
}

const ITEM_TYPE_CONFIG: Record<TripItemType, { label: string; cls: string }> = {
  attraction: { label: '景点', cls: 'item-badge--attraction' },
  food: { label: '美食', cls: 'item-badge--food' },
  transport: { label: '交通', cls: 'item-badge--transport' },
  accommodation: { label: '住宿', cls: 'item-badge--accommodation' },
  rest: { label: '休息', cls: 'item-badge--rest' }
};

const TRANSPORT_MODE_LABELS: Record<TransportMode, string> = {
  public_transit: '公交/地铁',
  taxi: '打车出行',
  driving: '自驾/租车',
  walk_transit: '步行+公交'
};

export function TripItemCard({ item, isLast = false, onItemClick, onReplaceClick }: TripItemCardProps) {
  const typeConfig = ITEM_TYPE_CONFIG[item.type] || { label: item.type, cls: '' };

  const handleCardClick = () => {
    if (onItemClick) {
      onItemClick(item);
    }
  };

  const handleReplaceClick = (e: any) => {
    e.stopPropagation?.();
    if (onReplaceClick) {
      onReplaceClick(item);
    }
  };

  const transport = item.transportToNext;

  return (
    <View className="trip-item-card-wrapper">
      <View className="trip-item-card" onClick={handleCardClick}>
        {/* Top meta row: Time + Type badge + Cost */}
        <View className="card-top-row">
          <View className="time-badge">
            <Text className="time-badge__text">
              {item.startTime} - {item.endTime}
            </Text>
          </View>

          <View className="card-top-right">
            <View className={`item-badge ${typeConfig.cls}`}>
              <Text className="item-badge__text">{typeConfig.label}</Text>
            </View>

            {onReplaceClick && (
              <View className="item-replace-btn" onClick={handleReplaceClick}>
                <Text className="item-replace-btn__text">🔄 替换</Text>
              </View>
            )}

            {item.estimatedCostCny !== undefined && item.estimatedCostCny > 0 && (
              <View className="cost-tag">
                <Text className="cost-tag__text">¥{item.estimatedCostCny}</Text>
              </View>
            )}
          </View>
        </View>

        {/* POI / Item Name */}
        <View className="item-title-row">
          <Text className="item-title">{item.name}</Text>
          {item.businessHoursStatus === 'unknown' && (
            <View className="status-pill status-pill--warn">
              <Text className="status-pill__text">营业时间待核实</Text>
            </View>
          )}
          {item.businessHoursStatus === 'conflict' && (
            <View className="status-pill status-pill--conflict">
              <Text className="status-pill__text">非推荐营业时段</Text>
            </View>
          )}
        </View>

        {/* Recommendation Reason */}
        {item.recommendationReason && (
          <View className="reason-box">
            <Text className="reason-label">推荐理由：</Text>
            <Text className="reason-text">{item.recommendationReason}</Text>
          </View>
        )}

        {/* Description */}
        {item.description && (
          <Text className="item-description">{item.description}</Text>
        )}

        {/* Address snapshot if present */}
        {item.address && (
          <View className="address-row">
            <Text className="address-icon">📍</Text>
            <Text className="address-text">{item.address}</Text>
          </View>
        )}

        {/* Tips list */}
        {item.tips && item.tips.length > 0 && (
          <View className="tips-list">
            {item.tips.map((tip, idx) => (
              <View key={idx} className="tip-item">
                <Text className="tip-dot">💡</Text>
                <Text className="tip-text">{tip}</Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Transport to next item leg */}
      {!isLast && transport && (
        <View className="transport-leg">
          <View className="transport-line" />
          <View className="transport-info-pill">
            <Text className="transport-icon">🚗</Text>
            <Text className="transport-text">
              {TRANSPORT_MODE_LABELS[transport.mode] || transport.mode} · {formatDistance(transport.distanceMeters)}
              {transport.durationMinutes !== null && transport.durationMinutes !== undefined
                ? ` · 约${transport.durationMinutes}分钟`
                : ' · 耗时待导航确认'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

