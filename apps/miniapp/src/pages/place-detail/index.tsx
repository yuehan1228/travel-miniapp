import { useCallback, useEffect, useState } from 'react';
import Taro, { useRouter } from '@tarojs/taro';
import { Button, Text, View } from '@tarojs/components';
import type { TripDetail, TripItem, TripItemType } from '@travel-miniapp/schemas';
import { ApiError } from '../../services/api.ts';
import { formatApiError, getTripDetail, replaceTripItem } from '../../services/trip.ts';
import { isNetworkError } from '../../services/error-message.ts';
import { isValidCoordinate, openMapLocation } from '../../services/map.ts';
import { PageState } from '../../components/page-state/index.tsx';
import './index.scss';

const ITEM_TYPE_CONFIG: Record<TripItemType, { label: string; icon: string; cls: string }> = {
  attraction: { label: '景点', icon: '🏛️', cls: 'type-badge--attraction' },
  food: { label: '美食', icon: '🍜', cls: 'type-badge--food' },
  transport: { label: '交通', icon: '🚆', cls: 'type-badge--transport' },
  accommodation: { label: '住宿', icon: '🏨', cls: 'type-badge--accommodation' },
  rest: { label: '休息', icon: '☕', cls: 'type-badge--rest' }
};

const COST_BASIS_LABELS: Record<string, string> = {
  provider: '官方/数据源参考价',
  user_input: '预算分配',
  model_estimate: '预估参考',
  unknown: '暂无价格数据'
};

export default function PlaceDetailPage() {
  const router = useRouter<{ tripId?: string; itemId?: string; poiId?: string }>();
  const { tripId, itemId, poiId } = router.params;

  const [pageState, setPageState] = useState<'loading' | 'success' | 'not_found' | 'offline' | 'error'>('loading');
  const [item, setItem] = useState<TripItem | null>(null);
  const [dayIndex, setDayIndex] = useState<number>(1);
  const [errorText, setErrorText] = useState('');
  const [navigating, setNavigating] = useState(false);
  const [replacing, setReplacing] = useState(false);

  const fetchPlaceDetail = useCallback(async () => {
    if (!tripId) {
      setPageState('not_found');
      setErrorText('缺少行程标识参数');
      return;
    }

    setPageState('loading');
    setErrorText('');

    try {
      const trip: TripDetail = await getTripDetail(tripId);
      const days = trip.planSnapshot?.days || [];
      let foundItem: TripItem | null = null;
      let foundDay = 1;

      for (const day of days) {
        for (const it of day.items || []) {
          if ((itemId && it.clientId === itemId) || (poiId && it.poiId === poiId)) {
            foundItem = it;
            foundDay = day.dayIndex;
            break;
          }
        }
        if (foundItem) break;
      }

      if (!foundItem) {
        setPageState('not_found');
        setErrorText('未在当前行程中找到该地点信息');
        return;
      }

      setItem(foundItem);
      setDayIndex(foundDay);
      setPageState('success');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.statusCode === 404 || err.code === 'TRIP_NOT_FOUND') {
          setPageState('not_found');
          setErrorText('行程不存在或已被删除');
          return;
        }
        if (err.statusCode === 403 || err.code === 'FORBIDDEN' || err.code === 'TRIP_FORBIDDEN') {
          setPageState('not_found');
          setErrorText('暂无权限查看此行程地点');
          return;
        }
      }
      if (isNetworkError(err)) {
        setPageState('offline');
        setErrorText(formatApiError(err));
        return;
      }
      setPageState('error');
      setErrorText(formatApiError(err));
    }
  }, [tripId, itemId, poiId]);

  useEffect(() => {
    fetchPlaceDetail();
  }, [fetchPlaceDetail]);

  const handleOpenNavigation = async () => {
    if (!item?.location || !isValidCoordinate(item.location)) {
      Taro.showToast({
        title: '暂无有效经纬度坐标',
        icon: 'none'
      });
      return;
    }

    setNavigating(true);
    try {
      await openMapLocation({
        latitude: item.location.latitude,
        longitude: item.location.longitude,
        name: item.name,
        address: item.address
      });
    } catch (err: unknown) {
      Taro.showToast({
        title: err instanceof Error ? err.message : '打开导航失败',
        icon: 'none'
      });
    } finally {
      setNavigating(false);
    }
  };

  const handleReplacePlace = () => {
    if (!item || !tripId || replacing) return;

    Taro.showModal({
      title: '替换地点',
      content: `将在周边精选候选地点中替换「${item.name}」，并自动重算前后相邻路线。`,
      confirmText: '确认替换',
      cancelText: '取消',
      success: async (res) => {
        if (res.confirm) {
          try {
            setReplacing(true);
            Taro.showLoading({ title: 'AI 正在替换...' });
            const response = await replaceTripItem(tripId, {
              dayIndex,
              itemClientId: item.clientId
            });
            Taro.hideLoading();
            Taro.showToast({
              title: `已替换为「${response.replacedItem.name}」`,
              icon: 'success'
            });
            setItem(response.replacedItem);
          } catch (err: unknown) {
            Taro.hideLoading();
            Taro.showToast({
              title: formatApiError(err),
              icon: 'none'
            });
          } finally {
            setReplacing(false);
          }
        }
      }
    });
  };

  const goBack = () => {
    if (Taro.getCurrentPages().length > 1) {
      Taro.navigateBack();
    } else if (tripId) {
      Taro.redirectTo({ url: `/pages/trip-detail/index?id=${tripId}` });
    } else {
      Taro.reLaunch({ url: '/pages/index/index' });
    }
  };

  if (pageState === 'loading') {
    return (
      <View className="place-detail-page">
        <PageState state="loading" loadingText="正在加载地点信息..." />
      </View>
    );
  }

  if (pageState === 'not_found') {
    return (
      <View className="place-detail-page">
        <PageState
          state="empty"
          icon="📍"
          title="地点未找到"
          description={errorText}
          onSecondary={goBack}
          secondaryText="返回"
        />
      </View>
    );
  }

  if (pageState === 'offline') {
    return (
      <View className="place-detail-page">
        <PageState
          state="offline"
          description={errorText}
          onRetry={fetchPlaceDetail}
          retryText="重新加载"
          onSecondary={goBack}
          secondaryText="返回"
        />
      </View>
    );
  }

  if (pageState === 'error') {
    return (
      <View className="place-detail-page">
        <PageState
          state="error"
          title="加载失败"
          description={errorText}
          onRetry={fetchPlaceDetail}
          retryText="重新加载"
          onSecondary={goBack}
          secondaryText="返回"
        />
      </View>
    );
  }

  if (!item) return null;

  const typeConfig = ITEM_TYPE_CONFIG[item.type] || {
    label: item.type,
    icon: '📍',
    cls: ''
  };

  const hasValidCoord = isValidCoordinate(item.location);

  return (
    <View className="place-detail-page">
      {/* Visual Header / Placeholder Banner */}
      <View className="place-banner">
        <View className="place-banner__icon-wrap">
          <Text className="place-banner__icon">{typeConfig.icon}</Text>
        </View>
        <Text className="place-banner__title">{item.name}</Text>
        <Text className="place-banner__hint">地点快照 · 以现场实际情况为准</Text>
      </View>

      {/* Main Info Card */}
      <View className="detail-card">
        <View className="card-header-row">
          <View className={`type-badge ${typeConfig.cls}`}>
            <Text className="type-badge__text">{typeConfig.label}</Text>
          </View>
          <Text className="schedule-time">
            第{dayIndex}天 · {item.startTime} - {item.endTime}
          </Text>
        </View>

        {/* Business Hours Verification Status */}
        <View className="business-status-row">
          {item.businessHoursStatus === 'verified' ? (
            <View className="status-pill status-pill--verified">
              <Text className="status-pill__text">✅ 营业时间：已核实</Text>
            </View>
          ) : item.businessHoursStatus === 'conflict' ? (
            <View className="status-pill status-pill--conflict">
              <Text className="status-pill__text">⚠️ 营业时间：可能非推荐时段，出行前请核实</Text>
            </View>
          ) : (
            <View className="status-pill status-pill--unknown">
              <Text className="status-pill__text">ℹ️ 营业时间：待现场或行前确认</Text>
            </View>
          )}
        </View>

        {/* Address & Navigation Card */}
        <View className="address-section">
          <View className="address-info">
            <Text className="address-label">📍 地点地址</Text>
            <Text className="address-text">
              {item.address || '暂无详细街道地址'}
            </Text>
          </View>

          <Button
            className={`nav-btn ${hasValidCoord ? 'nav-btn--active' : 'nav-btn--disabled'}`}
            onClick={handleOpenNavigation}
            loading={navigating}
            disabled={!hasValidCoord || navigating}
          >
            {hasValidCoord ? '🚗 地图导航' : '暂无坐标'}
          </Button>
        </View>

        {!hasValidCoord && (
          <Text className="no-coord-hint">
            * 该地点暂未提供高精度经纬度，无法直接唤起地图导航
          </Text>
        )}
      </View>

      {/* Recommendation Reason */}
      {item.recommendationReason && (
        <View className="detail-card">
          <Text className="card-section-title">💡 推荐理由</Text>
          <Text className="card-section-content">{item.recommendationReason}</Text>
        </View>
      )}

      {/* Description */}
      {item.description && (
        <View className="detail-card">
          <Text className="card-section-title">📖 地点简介</Text>
          <Text className="card-section-content">{item.description}</Text>
        </View>
      )}

      {/* Cost info */}
      {item.estimatedCostCny !== undefined && item.estimatedCostCny > 0 && (
        <View className="detail-card">
          <Text className="card-section-title">💰 预估费用</Text>
          <View className="cost-row">
            <Text className="cost-amount">¥{item.estimatedCostCny}</Text>
            <Text className="cost-basis">({COST_BASIS_LABELS[item.costBasis] || item.costBasis})</Text>
          </View>
        </View>
      )}

      {/* Tips */}
      {item.tips && item.tips.length > 0 && (
        <View className="detail-card">
          <Text className="card-section-title">📋 游玩贴士</Text>
          <View className="tips-container">
            {item.tips.map((tip, idx) => (
              <View key={idx} className="tip-row">
                <Text className="tip-dot">👉</Text>
                <Text className="tip-text">{tip}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Bottom Sticky Action Bar */}
      <View className="bottom-bar">
        <Button className="bottom-btn bottom-btn--secondary" onClick={goBack}>
          返回攻略
        </Button>
        <Button
          className="bottom-btn bottom-btn--replace"
          onClick={handleReplacePlace}
          loading={replacing}
        >
          🔄 换个地点
        </Button>
        {hasValidCoord && (
          <Button
            className="bottom-btn bottom-btn--primary"
            onClick={handleOpenNavigation}
            loading={navigating}
          >
            开启地图导航
          </Button>
        )}
      </View>
    </View>
  );
}

