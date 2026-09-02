import { useCallback, useEffect, useState } from 'react';
import Taro, { useRouter, useShareAppMessage, useShareTimeline } from '@tarojs/taro';
import { Button, ScrollView, Text, Textarea, View } from '@tarojs/components';
import type {
  TripDetail,
  TripItem,
  TripStatus,
  TravelPace,
  TransportPreference
} from '@travel-miniapp/schemas';
import { ApiError } from '../../services/api.ts';
import {
  adjustTrip,
  formatApiError,
  getTripDetail,
  toggleFavorite,
  deleteTrip,
  refreshTripWeather,
  regenerateDay,
  replaceTripItem
} from '../../services/trip.ts';
import { isNetworkError } from '../../services/error-message.ts';
import { PREFERENCE_LABELS } from '../../components/preference-selector/index.tsx';
import { DayTimeline } from '../../components/day-timeline/index.tsx';
import { AccommodationCard } from '../../components/accommodation-card/index.tsx';
import { BudgetSummaryCard } from '../../components/budget-summary/index.tsx';
import { PageState } from '../../components/page-state/index.tsx';
import './index.scss';

const PACE_MAP: Record<TravelPace, string> = {
  relaxed: '轻松休闲 (2-3处/天)',
  normal: '标准适中 (3-4处/天)',
  intensive: '充实紧凑 (4-6处/天)'
};

const TRANSPORT_MAP: Record<TransportPreference, string> = {
  public_transit: '公共交通优先',
  taxi: '打车出行优先',
  driving: '自驾租车优先',
  walk_transit: '步行+公交'
};

const STATUS_TEXT: Record<TripStatus, { label: string; cls: string }> = {
  draft: { label: '草稿待生成', cls: 'status-tag--draft' },
  queued: { label: '排队中', cls: 'status-tag--queued' },
  generating: { label: 'AI 生成中', cls: 'status-tag--generating' },
  ready: { label: '攻略已生成', cls: 'status-tag--ready' },
  failed: { label: '生成失败', cls: 'status-tag--failed' }
};

export default function TripDetailPage() {
  const router = useRouter();
  const tripId = router.params.id;

  const [pageState, setPageState] = useState<'loading' | 'success' | 'not_found' | 'forbidden' | 'offline' | 'error'>('loading');
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [errorText, setErrorText] = useState('');
  const [activeDayIndex, setActiveDayIndex] = useState(0);
  const [regeneratingDay, setRegeneratingDay] = useState(false);
  const [replacingItem, setReplacingItem] = useState(false);
  const [adjustingTrip, setAdjustingTrip] = useState(false);
  const [adjustModalVisible, setAdjustModalVisible] = useState(false);
  const [adjustInputText, setAdjustInputText] = useState('');
  const [refreshingWeather, setRefreshingWeather] = useState(false);

  const fetchDetail = useCallback(async () => {
    if (!tripId) {
      setPageState('not_found');
      setErrorText('缺少行程参数');
      return;
    }

    setPageState('loading');
    setErrorText('');

    try {
      const data = await getTripDetail(tripId);
      setTrip(data);
      setPageState('success');
      setActiveDayIndex(0);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.statusCode === 404 || err.code === 'TRIP_NOT_FOUND') {
          setPageState('not_found');
          setErrorText('攻略不存在或已被删除');
          return;
        }
        if (err.statusCode === 403 || err.code === 'FORBIDDEN' || err.code === 'TRIP_FORBIDDEN') {
          setPageState('forbidden');
          setErrorText('暂无权限查看此攻略');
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
  }, [tripId]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  useShareAppMessage(() => {
    return {
      title: trip ? `${trip.destinationName}旅游攻略 - 共${trip.planSnapshot?.days?.length || 1}天行程` : 'AI 旅游攻略',
      path: `/pages/trip-detail/index?id=${encodeURIComponent(tripId || '')}`
    };
  });

  useShareTimeline(() => {
    return {
      title: trip ? `${trip.destinationName}定制旅游攻略` : 'AI 旅游攻略',
      query: `id=${encodeURIComponent(tripId || '')}`
    };
  });

  const goHome = () => {
    Taro.reLaunch({ url: '/pages/index/index' });
  };

  const goToGenerating = () => {
    if (tripId) {
      Taro.navigateTo({ url: `/pages/generating/index?id=${tripId}` });
    }
  };

  const handleItemClick = (item: TripItem) => {
    if (tripId && item.clientId) {
      Taro.navigateTo({
        url: `/pages/place-detail/index?tripId=${tripId}&itemId=${item.clientId}${item.poiId ? `&poiId=${item.poiId}` : ''}`
      });
    }
  };

  const handleToggleFavorite = async () => {
    if (!trip) return;
    const nextFavorite = !trip.isFavorite;
    try {
      await toggleFavorite(trip.id, nextFavorite);
      setTrip((prev) => (prev ? { ...prev, isFavorite: nextFavorite } : null));
      Taro.showToast({
        title: nextFavorite ? '已加入收藏' : '已取消收藏',
        icon: 'success'
      });
    } catch (err: unknown) {
      Taro.showToast({
        title: formatApiError(err),
        icon: 'none'
      });
    }
  };

  const handleDeleteTrip = () => {
    if (!trip) return;
    if (trip.status === 'generating') {
      Taro.showToast({
        title: '攻略生成中，暂不可删除',
        icon: 'none'
      });
      return;
    }

    Taro.showModal({
      title: '确认删除攻略',
      content: `确定要删除「${trip.destinationName}」这篇旅游攻略吗？删除后将无法恢复。`,
      confirmText: '删除',
      confirmColor: '#e53935',
      cancelText: '取消',
      success: async (res) => {
        if (res.confirm) {
          try {
            await deleteTrip(trip.id);
            Taro.showToast({
              title: '攻略已删除',
              icon: 'success'
            });
            setTimeout(() => {
              Taro.reLaunch({ url: '/pages/trips/index' });
            }, 600);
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

  const handleRegenerateCurrentDay = async (targetDayIndex: number, targetDayDate: string) => {
    if (!trip || regeneratingDay) return;

    Taro.showModal({
      title: `重算第 ${targetDayIndex} 天行程`,
      content: `将根据最新天气与周边候选重新规划「第 ${targetDayIndex} 天 (${targetDayDate})」的行程，其他天行程保持不变并升级新版本。`,
      confirmText: '开始重算',
      cancelText: '取消',
      success: async (res) => {
        if (res.confirm) {
          try {
            setRegeneratingDay(true);
            Taro.showLoading({ title: 'AI 正在重算此日...' });
            const response = await regenerateDay(trip.id, {
              dayIndex: targetDayIndex,
              expectedCurrentVersion: trip.currentVersion
            });
            Taro.hideLoading();
            Taro.showToast({
              title: `第 ${targetDayIndex} 天已更新至 v${response.version}`,
              icon: 'success'
            });
            setTrip((prev) =>
              prev
                ? {
                    ...prev,
                    currentVersion: response.version,
                    planSnapshot: response.planSnapshot
                  }
                : null
            );
          } catch (err: unknown) {
            Taro.hideLoading();
            Taro.showToast({
              title: formatApiError(err),
              icon: 'none'
            });
          } finally {
            setRegeneratingDay(false);
          }
        }
      }
    });
  };

  const handleReplaceItem = (item: TripItem) => {
    if (!trip || replacingItem || regeneratingDay) return;

    Taro.showModal({
      title: `替换地点「${item.name}」`,
      content: `AI 将在附近精选候选地点中为您挑选同类替代地点，并重新规划前后相邻路线。`,
      confirmText: '开始替换',
      cancelText: '取消',
      success: async (res) => {
        if (res.confirm) {
          try {
            setReplacingItem(true);
            Taro.showLoading({ title: 'AI 正在替换地点...' });
            const currentDayObj = (trip.planSnapshot?.days || [])[activeDayIndex];
            const targetDayIndex = currentDayObj?.dayIndex || 1;
            const response = await replaceTripItem(trip.id, {
              dayIndex: targetDayIndex,
              itemClientId: item.clientId,
              expectedCurrentVersion: trip.currentVersion
            });
            Taro.hideLoading();
            Taro.showToast({
              title: `已替换为「${response.replacedItem.name}」`,
              icon: 'success'
            });
            setTrip((prev) =>
              prev
                ? {
                    ...prev,
                    currentVersion: response.version,
                    planSnapshot: response.planSnapshot
                  }
                : null
            );
          } catch (err: unknown) {
            Taro.hideLoading();
            Taro.showToast({
              title: formatApiError(err),
              icon: 'none'
            });
          } finally {
            setReplacingItem(false);
          }
        }
      }
    });
  };

  const handleSubmitAdjust = async (customInstruction?: string) => {
    const instruction = (customInstruction || adjustInputText).trim();
    if (!instruction || !trip || adjustingTrip || regeneratingDay || replacingItem) return;

    try {
      setAdjustingTrip(true);
      setAdjustModalVisible(false);
      Taro.showLoading({ title: 'AI 正在理解并调整...' });
      const currentDayObj = (trip.planSnapshot?.days || [])[activeDayIndex];
      const targetDayIndex = currentDayObj?.dayIndex || 1;

      const response = await adjustTrip(trip.id, {
        instruction,
        expectedCurrentVersion: trip.currentVersion,
        targetDayIndex
      });

      Taro.hideLoading();
      Taro.showToast({
        title: response.summary || '已成功调整行程',
        icon: 'success'
      });
      setTrip((prev) =>
        prev
          ? {
              ...prev,
              currentVersion: response.version,
              planSnapshot: response.planSnapshot
            }
          : null
      );
      setAdjustInputText('');
    } catch (err: unknown) {
      Taro.hideLoading();
      Taro.showToast({
        title: formatApiError(err),
        icon: 'none'
      });
    } finally {
      setAdjustingTrip(false);
    }
  };

  const hasClimateOrUnavailableWeather = Boolean(
    (trip?.planSnapshot?.weather || []).some(
      (w) => w.weatherType === 'climate_reference' || w.weatherType === 'unavailable'
    )
  );

  const handleRefreshWeather = async () => {
    if (!trip || refreshingWeather) return;

    try {
      setRefreshingWeather(true);
      Taro.showLoading({ title: '正在刷新天气预报...' });
      const response = await refreshTripWeather(trip.id, {
        expectedCurrentVersion: trip.currentVersion
      });
      Taro.hideLoading();
      Taro.showToast({
        title: response.notice || '天气已更新',
        icon: 'success'
      });
      if (response.refreshed) {
        setTrip((prev) =>
          prev
            ? {
                ...prev,
                currentVersion: response.version,
                planSnapshot: response.planSnapshot
              }
            : null
        );
      }
    } catch (err: unknown) {
      Taro.hideLoading();
      Taro.showToast({
        title: formatApiError(err),
        icon: 'none'
      });
    } finally {
      setRefreshingWeather(false);
    }
  };

  const handleOpenTripMap = () => {
    if (!trip) return;
    const currentDayObj = (trip.planSnapshot?.days || [])[activeDayIndex];
    const targetDayIndex = currentDayObj?.dayIndex || 1;
    Taro.navigateTo({
      url: `/pages/trip-map/index?id=${trip.id}&dayIndex=${targetDayIndex}`
    });
  };

  if (pageState === 'loading') {
    return (
      <View className="trip-detail-page">
        <PageState state="loading" loadingText="正在加载行程详情..." />
      </View>
    );
  }

  if (pageState === 'not_found') {
    return (
      <View className="trip-detail-page">
        <PageState
          state="empty"
          icon="📭"
          title="未找到行程"
          description={errorText}
          onSecondary={goHome}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  if (pageState === 'forbidden') {
    return (
      <View className="trip-detail-page">
        <PageState
          state="error"
          icon="🔒"
          title="无权访问"
          description={errorText}
          onSecondary={goHome}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  if (pageState === 'offline') {
    return (
      <View className="trip-detail-page">
        <PageState
          state="offline"
          description={errorText}
          onRetry={fetchDetail}
          retryText="重新加载"
          onSecondary={goHome}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  if (pageState === 'error') {
    return (
      <View className="trip-detail-page">
        <PageState
          state="error"
          title="加载失败"
          description={errorText}
          onRetry={fetchDetail}
          retryText="重新加载"
          onSecondary={goHome}
          secondaryText="返回首页"
        />
      </View>
    );
  }

  if (!trip) return null;

  const currentStatus = STATUS_TEXT[trip.status] || { label: trip.status, cls: '' };
  const plan = trip.planSnapshot;
  const days = plan?.days || [];
  const currentDay = days[activeDayIndex] || days[0];
  const matchingWeather = plan?.weather?.find(
    (w) => w.date === currentDay?.weatherDate || w.date === currentDay?.date
  );

  return (
    <View className="trip-detail-page">
      {/* Header Info Card */}
      <View className="header-card">
        <View className="header-title-row">
          <View className="header-title-left">
            <Text className="header-title">{trip.destinationName}</Text>
            <View className={`status-tag ${currentStatus.cls}`}>
              <Text className="status-tag__text">{currentStatus.label}</Text>
            </View>
          </View>
          <View className="header-actions">
            <View
              className={`header-btn ${trip.isFavorite ? 'header-btn--fav-active' : ''}`}
              onClick={handleToggleFavorite}
            >
              <Text className="header-btn__icon">{trip.isFavorite ? '★' : '☆'}</Text>
              <Text className="header-btn__text">{trip.isFavorite ? '已收藏' : '收藏'}</Text>
            </View>
            {trip.status !== 'generating' && (
              <View className="header-btn header-btn--delete" onClick={handleDeleteTrip}>
                <Text className="header-btn__icon">🗑️</Text>
                <Text className="header-btn__text">删除</Text>
              </View>
            )}
          </View>
        </View>

        <Text className="header-dates">
          {trip.startDate} 至 {trip.endDate}
          {days.length > 0 ? ` · 共${days.length}天` : ''} · {trip.peopleCount}人出行
        </Text>

        <View className="meta-grid">
          <View className="meta-item">
            <Text className="meta-label">游玩节奏</Text>
            <Text className="meta-value">{PACE_MAP[trip.pace] || trip.pace}</Text>
          </View>
          <View className="meta-item">
            <Text className="meta-label">交通偏好</Text>
            <Text className="meta-value">{TRANSPORT_MAP[trip.transportPreference] || trip.transportPreference}</Text>
          </View>
          {(plan?.budget?.totalEstimatedCny !== undefined || trip.budgetTotal !== null) && (
            <View className="meta-item">
              <Text className="meta-label">预估总预算</Text>
              <Text className="meta-value">
                ¥{plan?.budget?.totalEstimatedCny ?? trip.budgetTotal}
                {plan?.budget?.perPersonEstimatedCny ? ` (人均¥${plan.budget.perPersonEstimatedCny})` : ''}
              </Text>
            </View>
          )}
          {trip.departureCity && (
            <View className="meta-item">
              <Text className="meta-label">出发地</Text>
              <Text className="meta-value">{trip.departureCity}</Text>
            </View>
          )}
        </View>

        {trip.preferences && trip.preferences.length > 0 && (
          <View className="preferences-row">
            <Text className="preferences-label">偏好标签：</Text>
            <View className="tags-container">
              {trip.preferences.map((p) => (
                <View key={p} className="tag-pill">
                  <Text className="tag-pill__text">{PREFERENCE_LABELS[p] || p}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {trip.additionalRequirements && (
          <View className="requirements-box">
            <Text className="requirements-label">补充要求：</Text>
            <Text className="requirements-content">{trip.additionalRequirements}</Text>
          </View>
        )}
      </View>

      {/* Data notices alert banner if present */}
      {plan?.dataNotices && plan.dataNotices.length > 0 && (
        <View className="notices-section">
          {plan.dataNotices.map((notice, idx) => (
            <View key={idx} className="notice-banner">
              <Text className="notice-banner__icon">ℹ️</Text>
              <View className="notice-banner__content">
                <Text className="notice-banner__title">{notice.title}</Text>
                <Text className="notice-banner__desc">{notice.message}</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Weather Refresh Banner (for far-future trips entering forecast window) */}
      {hasClimateOrUnavailableWeather && trip.status === 'ready' && (
        <View className="weather-refresh-banner">
          <View className="weather-refresh-info">
            <Text className="weather-refresh-icon">💡</Text>
            <Text className="weather-refresh-text">出行临近，可一键刷新为最新实时天气预报</Text>
          </View>
          <View
            className={`weather-refresh-btn ${refreshingWeather ? 'weather-refresh-btn--disabled' : ''}`}
            onClick={handleRefreshWeather}
          >
            <Text className="weather-refresh-btn__text">
              {refreshingWeather ? '刷新中...' : '立即刷新'}
            </Text>
          </View>
        </View>
      )}

      {/* Main Content: Timeline vs Draft states */}
      {trip.status === 'ready' && plan && days.length > 0 ? (
        <View className="plan-container">
          {/* Day Navigation Tabs */}
          <View className="day-tabs-wrapper">
            <ScrollView className="day-tabs-scroll" scrollX scrollWithAnimation>
              <View className="day-tabs-inner">
                {days.map((d, idx) => {
                  const isActive = activeDayIndex === idx;
                  return (
                    <View
                      key={d.dayIndex}
                      className={`day-tab-btn ${isActive ? 'day-tab-btn--active' : ''}`}
                      onClick={() => setActiveDayIndex(idx)}
                    >
                      <Text className="day-tab-btn__day">第{d.dayIndex}天</Text>
                      <Text className="day-tab-btn__date">{d.date.slice(5)}</Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>

          {/* Active Day Action & Timeline */}
          {currentDay && (
            <>
              <View className="day-action-row">
                <View className="day-action-group">
                  <View className="day-action-btn" onClick={handleOpenTripMap}>
                    <Text className="day-action-btn__icon">🗺️</Text>
                    <Text className="day-action-btn__text">地图</Text>
                  </View>
                  {trip.isOwner !== false && (
                    <>
                      <View
                        className={`day-action-btn ${adjustingTrip ? 'day-action-btn--disabled' : ''}`}
                        onClick={() => setAdjustModalVisible(true)}
                      >
                        <Text className="day-action-btn__icon">💬</Text>
                        <Text className="day-action-btn__text">{adjustingTrip ? '调整中...' : '智能调整'}</Text>
                      </View>
                      <View
                        className={`day-action-btn ${regeneratingDay ? 'day-action-btn--disabled' : ''}`}
                        onClick={() => handleRegenerateCurrentDay(currentDay.dayIndex, currentDay.date)}
                      >
                        <Text className="day-action-btn__icon">🔄</Text>
                        <Text className="day-action-btn__text">{regeneratingDay ? '重算中...' : '重算此日'}</Text>
                      </View>
                    </>
                  )}
                </View>
                <Text className="day-action-tip">版本 v{trip.currentVersion} · 局部微调与重算</Text>
              </View>
              <DayTimeline
                day={currentDay}
                weather={matchingWeather}
                onItemClick={handleItemClick}
                onReplaceItem={trip.isOwner !== false ? handleReplaceItem : undefined}
              />
            </>
          )}

          {/* Accommodation Suggestions Section */}
          {plan.accommodation && plan.accommodation.length > 0 && (
            <View className="section-card">
              <View className="section-title-row">
                <Text className="section-title">🏨 住宿区域建议</Text>
              </View>
              <View className="accommodation-list">
                {plan.accommodation.map((acc, idx) => (
                  <View key={idx} className="accommodation-item">
                    <Text className="acc-area-name">{acc.areaName}</Text>
                    <Text className="acc-reason">{acc.recommendedReason}</Text>
                    {acc.targetCrowd && (
                      <Text className="acc-meta">适合人群：{acc.targetCrowd}</Text>
                    )}
                    {acc.transportNote && (
                      <Text className="acc-meta">交通便捷度：{acc.transportNote}</Text>
                    )}
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Transportation Suggestions Section */}
          {plan.transportation && plan.transportation.length > 0 && (
            <View className="section-card">
              <View className="section-title-row">
                <Text className="section-title">🚆 交通出行建议</Text>
              </View>
              <View className="transport-suggestion-list">
                {plan.transportation.map((t, idx) => (
                  <View key={idx} className="transport-suggestion-item">
                    <Text className="trans-title">{t.title}</Text>
                    <Text className="trans-desc">{t.description}</Text>
                    {t.tips && t.tips.length > 0 && (
                      <View className="trans-tips">
                        {t.tips.map((tip, tipIdx) => (
                          <Text key={tipIdx} className="trans-tip-text">· {tip}</Text>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Budget Breakdown Section */}
          {plan.budget && plan.budget.categories && plan.budget.categories.length > 0 && (
            <View className="section-card">
              <View className="section-title-row">
                <Text className="section-title">💰 预估预算明细</Text>
                <Text className="section-subtitle">总计 ¥{plan.budget.totalEstimatedCny}</Text>
              </View>
              <View className="budget-categories">
                {plan.budget.categories.map((cat, idx) => (
                  <View key={idx} className="budget-cat-row">
                    <Text className="budget-cat-name">{cat.category}</Text>
                    <Text className="budget-cat-cost">¥{cat.estimatedCostCny}</Text>
                  </View>
                ))}
              </View>
              {plan.budget.notes && plan.budget.notes.length > 0 && (
                <View className="budget-notes">
                  {plan.budget.notes.map((note, idx) => (
                    <Text key={idx} className="budget-note-text">· {note}</Text>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Overall Tips Section */}
          {plan.tips && plan.tips.length > 0 && (
            <View className="section-card">
              <View className="section-title-row">
                <Text className="section-title">📋 行程出行锦囊</Text>
              </View>
              <View className="overall-tips-list">
                {plan.tips.map((tip, idx) => (
                  <View key={idx} className="overall-tip-item">
                    <Text className="tip-bullet">💡</Text>
                    <Text className="tip-content">{tip}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>
      ) : (
        /* Non-ready or empty state */
        <View className="content-card">
          <View className="draft-empty-state">
            <Text className="draft-empty-title">
              {trip.status === 'draft'
                ? '草稿已保存'
                : trip.status === 'generating' || trip.status === 'queued'
                  ? '攻略生成中'
                  : trip.status === 'failed'
                    ? '生成遇到问题'
                    : '攻略规划'}
            </Text>
            <Text className="draft-empty-desc">
              {trip.status === 'draft'
                ? '基础旅游需求已录入，点击下方按钮开始 AI 生成定制行程。'
                : trip.status === 'generating' || trip.status === 'queued'
                  ? 'AI 正在查询实时天气、搜寻高德景点并规划最优路线...'
                  : trip.status === 'failed'
                    ? '上一轮生成未完成，您可以点击重新发起生成。'
                    : '暂无行程数据。'}
            </Text>
            <View className="btn-group" style={{ marginTop: '20px' }}>
              <Button className="action-btn action-btn--primary" onClick={goToGenerating}>
                {trip.status === 'draft'
                  ? '开始生成攻略'
                  : trip.status === 'generating' || trip.status === 'queued'
                    ? '查看生成进度'
                    : trip.status === 'failed'
                      ? '重新生成'
                      : '查看生成'}
              </Button>
            </View>
          </View>
        </View>
      )}

      {/* Natural Language Adjustment Modal */}
      {adjustModalVisible && (
        <View className="adjust-modal-mask" onClick={() => setAdjustModalVisible(false)}>
          <View className="adjust-modal-container" onClick={(e) => e.stopPropagation()}>
            <View className="adjust-modal-header">
              <Text className="adjust-modal-title">💬 AI 智能调整行程</Text>
              <Text className="adjust-modal-close" onClick={() => setAdjustModalVisible(false)}>
                ✕
              </Text>
            </View>
            <Textarea
              className="adjust-textarea"
              placeholder="请输入您的调整要求，如：这天太累了想轻松点、减少步行、晚上想加个夜市、推迟到上午10点出发等"
              value={adjustInputText}
              onInput={(e) => setAdjustInputText(e.detail.value)}
              maxlength={300}
            />
            <Text className="quick-chips-title">💡 快捷建议（点击直接执行）：</Text>
            <View className="quick-chips-container">
              {[
                '这一天太累了，想放慢节奏轻松一点',
                '减少步行距离，偏好轻松或室内游玩',
                '晚上想增加特色夜市或美食街',
                '推迟出发时间，上午想睡个懒觉'
              ].map((chip, idx) => (
                <View
                  key={idx}
                  className="quick-chip"
                  onClick={() => handleSubmitAdjust(chip)}
                >
                  <Text className="quick-chip__text">{chip}</Text>
                </View>
              ))}
            </View>
            <View className="adjust-modal-footer">
              <Button
                className="adjust-btn adjust-btn--cancel"
                onClick={() => setAdjustModalVisible(false)}
              >
                取消
              </Button>
              <Button
                className="adjust-btn adjust-btn--confirm"
                onClick={() => handleSubmitAdjust()}
                disabled={!adjustInputText.trim()}
              >
                开始调整
              </Button>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
