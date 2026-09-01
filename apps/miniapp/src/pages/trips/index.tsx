import { useCallback, useEffect, useState } from 'react';
import Taro, { usePullDownRefresh, useReachBottom } from '@tarojs/taro';
import { Text, View } from '@tarojs/components';
import type { TripSummary } from '@travel-miniapp/schemas';
import {
  listUserTrips,
  mergeTripItems,
  formatApiError,
  toggleFavorite,
  deleteTrip
} from '../../services/trip.ts';
import { isNetworkError } from '../../services/error-message.ts';
import { TripSummaryCard } from '../../components/trip-summary-card/index.tsx';
import { PageState } from '../../components/page-state/index.tsx';
import './index.scss';

const PAGE_SIZE = 10;

export default function TripsPage() {
  const [filter, setFilter] = useState<'all' | 'favorite'>('all');
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageState, setPageState] = useState<'loading' | 'success' | 'empty' | 'offline' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorText, setErrorText] = useState('');

  const fetchTrips = useCallback(async (isRefresh = false, activeFilter = filter) => {
    if (isRefresh) {
      setPageState((prev) => (prev === 'success' || prev === 'empty' ? prev : 'loading'));
    } else {
      setPageState('loading');
    }
    setErrorText('');

    try {
      const res = await listUserTrips({
        limit: PAGE_SIZE,
        favorite: activeFilter === 'favorite' ? true : undefined
      });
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
  }, [filter]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;

    setLoadingMore(true);
    try {
      const res = await listUserTrips({
        cursor: nextCursor,
        limit: PAGE_SIZE,
        favorite: filter === 'favorite' ? true : undefined
      });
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
  }, [nextCursor, loadingMore, filter]);

  useEffect(() => {
    fetchTrips(false, filter);
  }, [fetchTrips, filter]);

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

  const handleToggleFavorite = async (trip: TripSummary, e: any) => {
    const nextFavorite = !trip.isFavorite;
    try {
      await toggleFavorite(trip.id, nextFavorite);
      Taro.showToast({
        title: nextFavorite ? '已加入收藏' : '已取消收藏',
        icon: 'success'
      });
      if (filter === 'favorite' && !nextFavorite) {
        setTrips((prev) => prev.filter((t) => t.id !== trip.id));
      } else {
        setTrips((prev) =>
          prev.map((t) => (t.id === trip.id ? { ...t, isFavorite: nextFavorite } : t))
        );
      }
    } catch (err: unknown) {
      Taro.showToast({
        title: formatApiError(err),
        icon: 'none'
      });
    }
  };

  const handleDeleteTrip = (trip: TripSummary, e: any) => {
    if (trip.status === 'generating') {
      Taro.showToast({
        title: '攻略生成中，暂不可删除',
        icon: 'none'
      });
      return;
    }

    Taro.showModal({
      title: '确认删除',
      content: `确定要删除「${trip.destinationName}」这篇旅行攻略吗？删除后将无法恢复。`,
      confirmText: '删除',
      confirmColor: '#e53935',
      cancelText: '取消',
      success: async (res) => {
        if (res.confirm) {
          try {
            await deleteTrip(trip.id);
            Taro.showToast({
              title: '已删除',
              icon: 'success'
            });
            setTrips((prev) => prev.filter((t) => t.id !== trip.id));
          } catch (err: unknown) {
            Taro.showToast({
              title: formatApiError(err),
              icon: 'none'
            });
          }
        }
      }
    });
  };

  const goCreateTrip = () => {
    Taro.reLaunch({
      url: '/pages/index/index'
    });
  };

  return (
    <View className="trips-page-container">
      {/* Tabs Header */}
      <View className="trips-tabs-bar">
        <View
          className={`trips-tab-item ${filter === 'all' ? 'trips-tab-item--active' : ''}`}
          onClick={() => setFilter('all')}
        >
          <Text className="trips-tab-item__text">全部攻略</Text>
        </View>
        <View
          className={`trips-tab-item ${filter === 'favorite' ? 'trips-tab-item--active' : ''}`}
          onClick={() => setFilter('favorite')}
        >
          <Text className="trips-tab-item__text">我的收藏</Text>
        </View>
      </View>

      {pageState === 'loading' && (
        <PageState state="loading" loadingText="正在加载您的攻略列表..." />
      )}

      {pageState === 'empty' && (
        <PageState
          state="empty"
          icon={filter === 'favorite' ? '⭐' : '📭'}
          title={filter === 'favorite' ? '暂无收藏攻略' : '暂无旅行攻略'}
          description={
            filter === 'favorite'
              ? '您还没有收藏任何旅行攻略，在攻略详情或列表中点击星标即可收藏！'
              : '您还没有创建过旅行攻略，快去开启第一段定制旅程吧！'
          }
          onSecondary={filter === 'favorite' ? () => setFilter('all') : goCreateTrip}
          secondaryText={filter === 'favorite' ? '查看全部攻略' : '去创建攻略'}
        />
      )}

      {pageState === 'offline' && (
        <PageState
          state="offline"
          description={errorText}
          onRetry={() => fetchTrips(false, filter)}
          retryText="重新加载"
          onSecondary={goCreateTrip}
          secondaryText="返回首页"
        />
      )}

      {pageState === 'error' && (
        <PageState
          state="error"
          title="加载攻略列表失败"
          description={errorText}
          onRetry={() => fetchTrips(false, filter)}
          retryText="重新加载"
          onSecondary={goCreateTrip}
          secondaryText="返回首页"
        />
      )}

      {pageState === 'success' && (
        <>
          <View className="trips-header">
            <Text className="trips-title">
              {filter === 'favorite' ? '已收藏的旅行攻略' : '我的旅行攻略'}
            </Text>
            <Text className="trips-count">共 {trips.length} 篇攻略</Text>
          </View>

          <View className="trips-list">
            {trips.map((item) => (
              <TripSummaryCard
                key={item.id}
                trip={item}
                onClick={handleTripClick}
                onToggleFavorite={handleToggleFavorite}
                onDelete={handleDeleteTrip}
              />
            ))}
          </View>

          {/* Footer loading or end-of-list state */}
          <View className="trips-footer-status">
            {loadingMore && <Text className="status-text">正在加载更多攻略...</Text>}
            {!loadingMore && !nextCursor && trips.length > 0 && (
              <Text className="status-text">— 已加载全部攻略 —</Text>
            )}
          </View>
        </>
      )}
    </View>
  );
}

