import { useRef, useState } from 'react';
import Taro, { useShareAppMessage } from '@tarojs/taro';
import { Button, Input, Picker, Text, Textarea, View } from '@tarojs/components';
import type { TravelPace, TransportPreference, UserPreference } from '@travel-miniapp/schemas';
import { PreferenceSelector } from '../../components/preference-selector/index.tsx';
import { startTripGeneration } from '../../services/generation.ts';
import { createTripDraft } from '../../services/trip.ts';
import { formatUserErrorMessage } from '../../services/error-message.ts';
import {
  getDefaultFormData,
  getTodayDateString,
  validateTripForm,
  type TripFormData
} from './validator.ts';
import './index.scss';

const PACE_OPTIONS: { value: TravelPace; label: string; desc: string }[] = [
  { value: 'relaxed', label: '轻松', desc: '2-3处/天' },
  { value: 'normal', label: '适中', desc: '3-4处/天' },
  { value: 'intensive', label: '紧凑', desc: '4-6处/天' }
];

const TRANSPORT_OPTIONS: { value: TransportPreference; label: string }[] = [
  { value: 'public_transit', label: '公交地铁' },
  { value: 'taxi', label: '打车优先' },
  { value: 'driving', label: '自驾租车' },
  { value: 'walk_transit', label: '步行公交' }
];

function calculateDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 1;
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  if (isNaN(start) || isNaN(end) || end < start) return 1;
  return Math.round((end - start) / (86400 * 1000)) + 1;
}

export default function IndexPage() {
  const [form, setForm] = useState<TripFormData>(() => getDefaultFormData());
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const createdTripRef = useRef<{ id: string; destinationName: string } | null>(null);

  const todayStr = getTodayDateString();
  const totalDays = calculateDays(form.startDate, form.endDate);

  useShareAppMessage(() => {
    return {
      title: 'AI 旅游攻略 - 一键生成可执行定制行程',
      path: '/pages/index/index'
    };
  });

  const updateField = (key: string, value: any) => {
    createdTripRef.current = null;
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleStartDateChange = (e: { detail: { value: string } }) => {
    const newStart = e.detail.value;
    updateField('startDate', newStart);
    if (form.endDate < newStart) {
      updateField('endDate', newStart);
    }
  };

  const handleEndDateChange = (e: { detail: { value: string } }) => {
    updateField('endDate', e.detail.value);
  };

  const handlePeopleCountChange = (delta: number) => {
    const nextCount = form.peopleCount + delta;
    if (nextCount >= 1 && nextCount <= 20) {
      updateField('peopleCount', nextCount);
    }
  };

  const handlePreferencesChange = (preferences: UserPreference[]) => {
    updateField('preferences', preferences);
  };

  const handleSubmit = async () => {
    if (submitting) return;

    const validation = validateTripForm(form);
    if (!validation.isValid) {
      setErrors(validation.errors as Record<string, string>);
      const firstError = Object.values(validation.errors)[0];
      if (firstError) {
        Taro.showToast({ title: firstError, icon: 'none', duration: 2000 });
      }
      return;
    }

    setSubmitting(true);
    try {
      let tripId = createdTripRef.current?.id;
      let destName = createdTripRef.current?.destinationName;

      if (!tripId) {
        const trip = await createTripDraft(validation.dto!);
        tripId = trip.id;
        destName = trip.destinationName;
        createdTripRef.current = { id: tripId, destinationName: destName };
      }

      await startTripGeneration(tripId);
      Taro.navigateTo({
        url: `/pages/generating/index?tripId=${encodeURIComponent(tripId)}&destination=${encodeURIComponent(destName || validation.dto!.destination)}`
      });
    } catch (err: unknown) {
      const message = formatUserErrorMessage(err);
      Taro.showToast({ title: message, icon: 'none', duration: 2500 });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="page-container">
      {/* Header Banner */}
      <View className="hero-section">
        <View className="hero-top-bar">
          <Text className="hero-title">规划你的完美旅程</Text>
          <View className="hero-nav-actions">
            <View className="nav-btn" onClick={() => Taro.navigateTo({ url: '/pages/trips/index' })}>
              <Text className="nav-btn__text">🗺️ 我的攻略</Text>
            </View>
            <View className="nav-btn" onClick={() => Taro.navigateTo({ url: '/pages/profile/index' })}>
              <Text className="nav-btn__text">👤 我的</Text>
            </View>
          </View>
        </View>
        <Text className="hero-subtitle">智能算法结合真实地理数据，一键生成可执行攻略</Text>
      </View>

      {/* Main Form */}
      <View className="form-card">
        {/* 目的地 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">目的地</Text>
            <Text className="form-required">*</Text>
          </View>
          <Input
            className={`form-input ${errors.destination ? 'form-input--error' : ''}`}
            placeholder="你想去哪里？（例如：成都市、厦门市）"
            value={form.destination}
            maxlength={50}
            onInput={(e) => updateField('destination', e.detail.value)}
          />
          {errors.destination && <Text className="form-error-text">{errors.destination}</Text>}
        </View>

        {/* 日期选择 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">出行日期</Text>
            <Text className="form-required">*</Text>
            <Text className="form-tip">（最多10天）</Text>
          </View>

          <View className="date-picker-row">
            <Picker
              mode="date"
              start={todayStr}
              value={form.startDate}
              onChange={handleStartDateChange}
              className="date-picker-item"
            >
              <View className="date-picker-box">
                <Text className="date-picker-label">出发日期</Text>
                <Text className="date-picker-value">{form.startDate || '选择日期'}</Text>
              </View>
            </Picker>

            <View className="date-divider">
              <Text className="date-days-badge">{totalDays} 天</Text>
            </View>

            <Picker
              mode="date"
              start={form.startDate || todayStr}
              value={form.endDate}
              onChange={handleEndDateChange}
              className="date-picker-item"
            >
              <View className="date-picker-box">
                <Text className="date-picker-label">结束日期</Text>
                <Text className="date-picker-value">{form.endDate || '选择日期'}</Text>
              </View>
            </Picker>
          </View>

          {(errors.startDate || errors.endDate) && (
            <Text className="form-error-text">{errors.startDate || errors.endDate}</Text>
          )}
        </View>

        {/* 出行人数 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">出行人数</Text>
            <Text className="form-required">*</Text>
          </View>
          <View className="stepper-row">
            <Button
              className="stepper-btn"
              disabled={form.peopleCount <= 1}
              onClick={() => handlePeopleCountChange(-1)}
            >
              -
            </Button>
            <Text className="stepper-value">{form.peopleCount} 人</Text>
            <Button
              className="stepper-btn"
              disabled={form.peopleCount >= 20}
              onClick={() => handlePeopleCountChange(1)}
            >
              +
            </Button>
          </View>
          {errors.peopleCount && <Text className="form-error-text">{errors.peopleCount}</Text>}
        </View>

        {/* 游玩节奏 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">游玩节奏</Text>
            <Text className="form-required">*</Text>
          </View>
          <View className="option-pills">
            {PACE_OPTIONS.map((item) => (
              <View
                key={item.value}
                className={`option-pill ${form.pace === item.value ? 'option-pill--active' : ''}`}
                onClick={() => updateField('pace', item.value)}
              >
                <Text className="option-pill__title">{item.label}</Text>
                <Text className="option-pill__desc">{item.desc}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 交通偏好 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">交通偏好</Text>
            <Text className="form-required">*</Text>
          </View>
          <View className="option-pills">
            {TRANSPORT_OPTIONS.map((item) => (
              <View
                key={item.value}
                className={`option-pill option-pill--compact ${form.transportPreference === item.value ? 'option-pill--active' : ''}`}
                onClick={() => updateField('transportPreference', item.value)}
              >
                <Text className="option-pill__title">{item.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 兴趣偏好多选 */}
        <View className="form-group">
          <View className="form-label-row">
            <Text className="form-label">旅行偏好</Text>
            <Text className="form-tip">（可多选）</Text>
          </View>
          <PreferenceSelector value={form.preferences} onChange={handlePreferencesChange} />
        </View>

        {/* 更多要求折叠区 */}
        <View className="advanced-section">
          <View className="advanced-toggle" onClick={() => setShowAdvanced((prev) => !prev)}>
            <Text className="advanced-toggle__text">
              {showAdvanced ? '收起更多要求 ▲' : '更多要求（出发地/预算/特殊备注） ▼'}
            </Text>
          </View>

          {showAdvanced && (
            <View className="advanced-content">
              {/* 出发城市 */}
              <View className="form-group">
                <Text className="form-label">出发城市</Text>
                <Input
                  className={`form-input ${errors.departureCity ? 'form-input--error' : ''}`}
                  placeholder="例如：北京市（选填）"
                  value={form.departureCity}
                  maxlength={50}
                  onInput={(e) => updateField('departureCity', e.detail.value)}
                />
                {errors.departureCity && (
                  <Text className="form-error-text">{errors.departureCity}</Text>
                )}
              </View>

              {/* 预算 */}
              <View className="form-group">
                <Text className="form-label">总预算（元）</Text>
                <Input
                  className={`form-input ${errors.budget ? 'form-input--error' : ''}`}
                  type="digit"
                  placeholder="例如：5000（选填）"
                  value={form.budget}
                  onInput={(e) => updateField('budget', e.detail.value)}
                />
                {errors.budget && <Text className="form-error-text">{errors.budget}</Text>}
              </View>

              {/* 补充要求 */}
              <View className="form-group">
                <Text className="form-label">补充要求</Text>
                <Textarea
                  className={`form-textarea ${errors.additionalRequirements ? 'form-input--error' : ''}`}
                  placeholder="例如：带老人少走路、想吃地道早茶、不早起等（选填）"
                  value={form.additionalRequirements}
                  maxlength={500}
                  onInput={(e) => updateField('additionalRequirements', e.detail.value)}
                />
                {errors.additionalRequirements && (
                  <Text className="form-error-text">{errors.additionalRequirements}</Text>
                )}
              </View>
            </View>
          )}
        </View>

        {/* 提交按钮 */}
        <View className="submit-section">
          <Button
            className="submit-button"
            loading={submitting}
            disabled={submitting}
            onClick={handleSubmit}
          >
            开始生成攻略
          </Button>
        </View>
      </View>
    </View>
  );
}
