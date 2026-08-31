import { useCallback, useEffect, useState } from 'react';
import Taro, { useRouter } from '@tarojs/taro';
import { Button, ScrollView, Text, View } from '@tarojs/components';
import type {
  TripDetail,
  TripItem,
  TripStatus,
  TravelPace,
  TransportPreference
} from '@travel-miniapp/schemas';
import { ApiError } from '../../services/api.ts';
import { formatApiError, getTripDetail } from '../../services/trip.ts';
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
          <Text className="header-title">{trip.destinationName}</Text>
          <View className={`status-tag ${currentStatus.cls}`}>
            <Text className="status-tag__text">{currentStatus.label}</Text>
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

          {/* Active Day Timeline */}
          {currentDay && (
            <DayTimeline
              day={currentDay}
              weather={matchingWeather}
              onItemClick={handleItemClick}
            />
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
    </View>
  );
}
