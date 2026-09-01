import { useCallback, useEffect, useMemo, useState } from 'react';
import Taro, { useRouter } from '@tarojs/taro';
import { Button, Map, ScrollView, Text, View } from '@tarojs/components';
import type { TripDetail, TripItem } from '@travel-miniapp/schemas';
import { ApiError } from '../../services/api.ts';
import { formatApiError, getTripDetail } from '../../services/trip.ts';
import { isNetworkError } from '../../services/error-message.ts';
import { isValidCoordinate, openMapLocation } from '../../services/map.ts';
import { PageState } from '../../components/page-state/index.tsx';
import './index.scss';

export default function TripMapPage() {
  const router = useRouter<{ id?: string; dayIndex?: string }>();
  const tripId = router.params.id;
  const initialDayIndexParam = Number(router.params.dayIndex);

  const [pageState, setPageState] = useState<'loading' | 'success' | 'not_found' | 'offline' | 'error'>('loading');
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [errorText, setErrorText] = useState('');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [activeItem, setActiveItem] = useState<TripItem | null>(null);
  const [navigating, setNavigating] = useState(false);

  const fetchTrip = useCallback(async () => {
    if (!tripId) {
      setPageState('not_found');
      setErrorText('缺少行程标识参数');
      return;
    }

    setPageState('loading');
    setErrorText('');

    try {
      const data = await getTripDetail(tripId);
      setTrip(data);
      setPageState('success');

      // 初始化激活的天数（1-indexed 参数转为 0-indexed）
      const totalDays = data.planSnapshot?.days?.length || 1;
      let targetIdx = 0;
      if (!isNaN(initialDayIndexParam) && initialDayIndexParam >= 1 && initialDayIndexParam <= totalDays) {
        targetIdx = initialDayIndexParam - 1;
      }
      setSelectedDayIndex(targetIdx);

      // 默认选中该日的第一个有效 POI
      const initialDay = (data.planSnapshot?.days || [])[targetIdx];
      const firstValidItem = (initialDay?.items || []).find(
        (it) => it.location && isValidCoordinate(it.location)
      );
      setActiveItem(firstValidItem || null);
    } catch (err: unknown) {
      if (err instanceof ApiError && (err.statusCode === 404 || err.code === 'TRIP_NOT_FOUND')) {
        setPageState('not_found');
        setErrorText('攻略不存在或已被删除');
        return;
      }
      if (isNetworkError(err)) {
        setPageState('offline');
        setErrorText(formatApiError(err));
        return;
      }
      setPageState('error');
      setErrorText(formatApiError(err));
    }
  }, [tripId, initialDayIndexParam]);

  useEffect(() => {
    fetchTrip();
  }, [fetchTrip]);

  const days = useMemo(() => trip?.planSnapshot?.days || [], [trip]);
  const currentDay = useMemo(() => days[selectedDayIndex] || null, [days, selectedDayIndex]);

  // 提取当日带有有效经纬度的行程项
  const itemsWithCoords = useMemo(() => {
    if (!currentDay) return [];
    return currentDay.items.filter(
      (it) => it.location && isValidCoordinate(it.location)
    );
  }, [currentDay]);

  // 当日所有 POI 标记 (Markers)
  const markers = useMemo<any[]>(() => {
    return itemsWithCoords.map((item, idx) => ({
      id: idx,
      latitude: item.location!.latitude,
      longitude: item.location!.longitude,
      title: item.name,
      width: 32,
      height: 40,
      callout: {
        content: `${idx + 1}. ${item.name}`,
        color: '#1e293b',
        fontSize: 12,
        borderRadius: 8,
        padding: 6,
        bgColor: '#ffffff',
        display: 'ALWAYS'
      }
    }));
  }, [itemsWithCoords]);

  // 简易连线 (Polyline)
  const polylines = useMemo<any[]>(() => {
    if (itemsWithCoords.length < 2) return [];
    return [
      {
        points: itemsWithCoords.map((it) => ({
          latitude: it.location!.latitude,
          longitude: it.location!.longitude
        })),
        color: '#4f46e5',
        width: 4,
        arrowLine: true
      }
    ];
  }, [itemsWithCoords]);

  // 计算地图中心点与默认缩放
  const mapCenter = useMemo(() => {
    if (activeItem?.location && isValidCoordinate(activeItem.location)) {
      return {
        latitude: activeItem.location.latitude,
        longitude: activeItem.location.longitude
      };
    }
    if (itemsWithCoords.length > 0) {
      const avgLat =
        itemsWithCoords.reduce((acc, it) => acc + it.location!.latitude, 0) / itemsWithCoords.length;
      const avgLng =
        itemsWithCoords.reduce((acc, it) => acc + it.location!.longitude, 0) / itemsWithCoords.length;
      return { latitude: avgLat, longitude: avgLng };
    }
    if (trip?.destinationLocation && isValidCoordinate(trip.destinationLocation)) {
      return trip.destinationLocation;
    }
    return { latitude: 30.5728, longitude: 104.0668 };
  }, [activeItem, itemsWithCoords, trip]);

  const handleSelectDay = (idx: number) => {
    setSelectedDayIndex(idx);
    const targetDay = days[idx];
    const firstValid = (targetDay?.items || []).find(
      (it) => it.location && isValidCoordinate(it.location)
    );
    setActiveItem(firstValid || null);
  };

  const handleMarkerTap = (e: any) => {
    const markerId = e.detail?.markerId ?? e.markerId;
    if (typeof markerId === 'number' && itemsWithCoords[markerId]) {
      setActiveItem(itemsWithCoords[markerId]);
    }
  };

  const handleOpenNavigation = async () => {
    if (!activeItem?.location || !isValidCoordinate(activeItem.location)) {
      Taro.showToast({ title: '暂无有效坐标', icon: 'none' });
      return;
    }
    try {
      setNavigating(true);
      await openMapLocation({
        latitude: activeItem.location.latitude,
        longitude: activeItem.location.longitude,
        name: activeItem.name,
        address: activeItem.address || undefined
      });
    } catch {
      Taro.showToast({ title: '打开导航失败', icon: 'none' });
    } finally {
      setNavigating(false);
    }
  };

  const handleGoToDetail = () => {
    if (!tripId || !activeItem) return;
    Taro.navigateTo({
      url: `/pages/place-detail/index?tripId=${tripId}&itemId=${activeItem.clientId}&poiId=${activeItem.poiId || ''}`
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
      <View className="trip-map-page">
        <PageState state="loading" loadingText="正在加载行程地图..." />
      </View>
    );
  }

  if (pageState !== 'success' || !trip) {
    return (
      <View className="trip-map-page">
        <PageState
          state={pageState === 'offline' ? 'offline' : 'empty'}
          title={pageState === 'offline' ? '网络异常' : '未找到行程'}
          description={errorText}
          onRetry={fetchTrip}
          retryText="重试"
          onSecondary={goBack}
          secondaryText="返回"
        />
      </View>
    );
  }

  return (
    <View className="trip-map-page">
      {/* Native Map Component */}
      <Map
        className="map-container"
        latitude={mapCenter.latitude}
        longitude={mapCenter.longitude}
        scale={14}
        markers={markers}
        polyline={polylines}
        showLocation
        onError={() => {}}
        onMarkerTap={handleMarkerTap}
      />

      {/* Top Day Switcher */}
      <View className="map-top-bar">
        <ScrollView className="day-scroll-bar" scrollX scrollWithAnimation>
          <View className="day-chip-list">
            {days.map((d, idx) => (
              <View
                key={idx}
                className={`map-day-chip ${selectedDayIndex === idx ? 'map-day-chip--active' : ''}`}
                onClick={() => handleSelectDay(idx)}
              >
                <Text className="map-day-chip__text">
                  第{d.dayIndex}天 ({d.date.slice(5)})
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>

      {/* Floating Back Button */}
      <View className="map-back-btn" onClick={goBack}>
        <Text className="map-back-btn__text">‹</Text>
      </View>

      {/* Bottom Selected POI Card Overlay */}
      {activeItem && (
        <View className="map-bottom-card">
          <View className="poi-card-header">
            <View className="poi-card-title-group">
              <Text className="poi-card-badge">
                {activeItem.type === 'attraction'
                  ? '景点'
                  : activeItem.type === 'food'
                    ? '美食'
                    : activeItem.type === 'transport'
                      ? '交通'
                      : activeItem.type === 'accommodation'
                        ? '住宿'
                        : '地点'}
              </Text>
              <Text className="poi-card-name">{activeItem.name}</Text>
            </View>
            {activeItem.startTime && activeItem.endTime && (
              <Text className="poi-card-time">
                {activeItem.startTime} - {activeItem.endTime}
              </Text>
            )}
          </View>

          {activeItem.address && (
            <Text className="poi-card-address">📍 {activeItem.address}</Text>
          )}

          {activeItem.description && (
            <Text className="poi-card-desc">{activeItem.description}</Text>
          )}

          <View className="poi-card-actions">
            <Button className="poi-action-btn poi-action-btn--detail" onClick={handleGoToDetail}>
              地点详情
            </Button>
            <Button
              className="poi-action-btn poi-action-btn--nav"
              onClick={handleOpenNavigation}
              loading={navigating}
            >
              开启导航
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
