import { useCallback, useEffect, useState } from 'react';
import Taro, { usePullDownRefresh, useReachBottom } from '@tarojs/taro';
import { Text, View } from '@tarojs/components';
import type { TripSummary } from '@travel-miniapp/schemas';
import { listUserTrips, mergeTripItems, formatApiError } from '../../services/trip.ts';
import { isNetworkError } from '../../services/error-message.ts';
import { TripSummaryCard } from '../../components/trip-summary-card/index.tsx';
import { PageState } from '../../components/page-state/index.tsx';
import './index.scss';

const PAGE_SIZE = 10;

export default function TripsPage() {
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageState, setPageState] = useState<'loading' | 'success' | 'empty' | 'offline' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorText, setErrorText] = useState('');

  const fetchTrips = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setPageState((prev) => (prev === 'success' || prev === 'empty' ? prev : 'loading'));
    } else {
      setPageState('loading');
    }
    setErrorText('');

    try {
      const res = await listUserTrips({ limit: PAGE_SIZE });
      const items = res.items || [];
      setTrips(items);
      setNextCursor(res.nextCursor || null);

      if (items.length === 0) {
        setPageState('empty');
      } else {
        setPageState('success');
      }
    } catch (err: unknown) {
      if (isNetworkError(err)) {
        setPageState('offline');
      } else {
        setPageState('error');
      }
      setErrorText(formatApiError(err));
    } finally {
      if (isRefresh) {
        Taro.stopPullDownRefresh();
      }
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;

    setLoadingMore(true);
    try {
      const res = await listUserTrips({ cursor: nextCursor, limit: PAGE_SIZE });
      const newItems = res.items || [];
      setTrips((prev) => mergeTripItems(prev, newItems));
      setNextCursor(res.nextCursor || null);
    } catch (err: unknown) {
      Taro.showToast({
        title: formatApiError(err),
        icon: 'none'
      });
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);

  useEffect(() => {
    fetchTrips(false);
  }, [fetchTrips]);

  usePullDownRefresh(() => {
    fetchTrips(true);
  });

  useReachBottom(() => {
    loadMore();
  });

  const handleTripClick = (trip: TripSummary) => {
    if (trip.status === 'generating' || trip.status === 'queued') {
      Taro.navigateTo({
        url: `/pages/generating/index?tripId=${encodeURIComponent(trip.id)}&destination=${encodeURIComponent(trip.destinationName)}`
      });
    } else {
      Taro.navigateTo({
        url: `/pages/trip-detail/index?id=${encodeURIComponent(trip.id)}`
      });
    }
  };

  const goCreateTrip = () => {
    Taro.reLaunch({
      url: '/pages/index/index'
    });
  };

  if (pageState === 'loading') {
    return (
      <View className="trips-page-container">
        <PageState state="loading" loadingText="正在加载您的攻略列表..." />
      </View>
    );
  }

  if (pageState === 'empty') {
    return (
      <View className="trips-page-container">
        <PageState
          state="empty"
          title="暂无旅行攻略"
          description="您还没有创建过旅行攻略，快去开启第一段定制旅程吧！"
          onSecondary={goCreateTrip}
          secondaryText="去创建攻略"
        />
      </View>
    );
  }

  if (pageState === 'offline') {
    return (
      <View className="trips-page-container">
        <PageState
          state="offline"
          description={errorText}
          onRetry={() => fetchTrips(false)}
          retryText="重新加载"
          onSecondary={goCreateTrip}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  if (pageState === 'error') {
    return (
      <View className="trips-page-container">
        <PageState
          state="error"
          title="加载攻略列表失败"
          description={errorText}
          onRetry={() => fetchTrips(false)}
          retryText="重新加载"
          onSecondary={goCreateTrip}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  return (
    <View className="trips-page-container">
      <View className="trips-header">
        <Text className="trips-title">我的旅行攻略</Text>
        <Text className="trips-count">共 {trips.length} 篇攻略</Text>
      </View>

      <View className="trips-list">
        {trips.map((item) => (
          <TripSummaryCard key={item.id} trip={item} onClick={handleTripClick} />
        ))}
      </View>

      {/* Footer loading or end-of-list state */}
      <View className="trips-footer-status">
        {loadingMore && <Text className="status-text">正在加载更多攻略...</Text>}
        {!loadingMore && !nextCursor && trips.length > 0 && (
          <Text className="status-text">— 已加载全部攻略 —</Text>
        )}
      </View>
    </View>
  );
}

