import { useCallback, useEffect, useRef, useState } from 'react';
import Taro, { useRouter, useDidShow, useDidHide, useUnload } from '@tarojs/taro';
import { Button, Progress, Text, View } from '@tarojs/components';
import type { GenerationStage, GenerationStatus } from '@travel-miniapp/schemas';
import { ApiError } from '../../services/api.ts';
import {
  GENERATION_STAGES,
  getGenerationStatus,
  getStageDisplayInfo,
  getStageIndex,
  startTripGeneration
} from '../../services/generation.ts';
import { formatUserErrorMessage } from '../../services/error-message.ts';
import './index.scss';

const POLL_INTERVAL_MS = 2500;

function safeDecode(val?: string, fallback = ''): string {
  if (!val) return fallback;
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export default function GeneratingPage() {
  const router = useRouter<{ tripId?: string; destination?: string }>();
  const tripId = safeDecode(router.params.tripId, '');
  const destination = safeDecode(router.params.destination, '目的地');

  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [progress, setProgress] = useState<number>(5);
  const [currentStage, setCurrentStage] = useState<GenerationStage>('parsing_requirements');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryable, setRetryable] = useState<boolean>(true);
  const [retrying, setRetrying] = useState<boolean>(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPollingRef = useRef<boolean>(false);
  const isForegroundRef = useRef<boolean>(true);
  const isMountedRef = useRef<boolean>(true);

  const clearPollTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const navigateToDetail = useCallback((id: string) => {
    Taro.redirectTo({
      url: `/pages/trip-detail/index?id=${encodeURIComponent(id)}`
    });
  }, []);

  const pollStatus = useCallback(async () => {
    if (!tripId || !isForegroundRef.current || !isMountedRef.current) {
      return;
    }

    try {
      const data = await getGenerationStatus(tripId);
      if (!isMountedRef.current) return;

      setStatus(data);
      setProgress((prev) => Math.max(prev, data.progress || 5));
      setCurrentStage(data.stage);

      if (data.status === 'succeeded') {
        clearPollTimer();
        setProgress(100);
        Taro.showToast({ title: '攻略生成成功！', icon: 'success', duration: 1200 });
        setTimeout(() => {
          if (isMountedRef.current) {
            navigateToDetail(tripId);
          }
        }, 800);
        return;
      }

      if (data.status === 'failed') {
        clearPollTimer();
        setRetryable(data.retryable ?? true);
        const msg = data.errorMessage || '攻略生成遇到问题，请重试';
        setErrorMessage(msg);
        return;
      }

      // 继续轮询
      if (isForegroundRef.current && isMountedRef.current) {
        clearPollTimer();
        timerRef.current = setTimeout(() => {
          pollStatus();
        }, POLL_INTERVAL_MS);
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) return;

      // 若为网络波动，保持当前进度并继续重试下一次轮询
      if (isForegroundRef.current) {
        clearPollTimer();
        timerRef.current = setTimeout(() => {
          pollStatus();
        }, POLL_INTERVAL_MS);
      }
    }
  }, [tripId, clearPollTimer, navigateToDetail]);

  const startPolling = useCallback(() => {
    if (isPollingRef.current) return;
    isPollingRef.current = true;
    clearPollTimer();
    pollStatus();
  }, [clearPollTimer, pollStatus]);

  const stopPolling = useCallback(() => {
    isPollingRef.current = false;
    clearPollTimer();
  }, [clearPollTimer]);

  const handleRetry = async () => {
    if (retrying || !tripId) return;
    setRetrying(true);
    setErrorMessage(null);

    try {
      await startTripGeneration(tripId);
      setProgress(10);
      setCurrentStage('parsing_requirements');
      isPollingRef.current = false;
      startPolling();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'GENERATION_ALREADY_ACTIVE') {
        // 已在生成中，直接恢复轮询
        isPollingRef.current = false;
        startPolling();
        return;
      }
      const msg = formatUserErrorMessage(err);
      setErrorMessage(msg);
    } finally {
      setRetrying(false);
    }
  };

  const handleBackToForm = () => {
    Taro.navigateBack({
      fail: () => {
        Taro.redirectTo({ url: '/pages/index/index' });
      }
    });
  };

  useEffect(() => {
    isMountedRef.current = true;
    isForegroundRef.current = true;

    if (!tripId) {
      setErrorMessage('缺少行程标识，请返回重试');
      return;
    }

    startPolling();

    return () => {
      isMountedRef.current = false;
      stopPolling();
    };
  }, [tripId, startPolling, stopPolling]);

  useDidShow(() => {
    isForegroundRef.current = true;
    if (status?.status !== 'succeeded' && status?.status !== 'failed') {
      isPollingRef.current = false;
      startPolling();
    }
  });

  useDidHide(() => {
    isForegroundRef.current = false;
    stopPolling();
  });

  useUnload(() => {
    isMountedRef.current = false;
    stopPolling();
  });

  const currentStageInfo = getStageDisplayInfo(currentStage);
  const activeIndex = getStageIndex(currentStage);
  const isFailed = status?.status === 'failed' || !!errorMessage;

  return (
    <View className="generating-page">
      {/* Top Animation & Stage Heading */}
      <View className="hero-box">
        <View className={`icon-bubble ${isFailed ? 'icon-bubble--failed' : 'icon-bubble--pulsing'}`}>
          <Text className="icon-bubble__emoji">{isFailed ? '⚠️' : currentStageInfo.icon}</Text>
        </View>

        <Text className="hero-title">
          {isFailed ? '生成未完成' : `正在为你规划「${destination}」之旅`}
        </Text>

        <Text className="hero-desc">
          {isFailed ? (errorMessage || '遇到临时问题') : currentStageInfo.desc}
        </Text>
      </View>

      {/* Progress Bar */}
      <View className="progress-card">
        <View className="progress-info">
          <Text className="progress-label">{isFailed ? '进度中断' : currentStageInfo.label}</Text>
          <Text className="progress-percent">{isFailed ? `${progress}%` : `${progress}%`}</Text>
        </View>
        <Progress
          percent={progress}
          strokeWidth={8}
          borderRadius={4}
          activeColor={isFailed ? '#fa5151' : '#07c160'}
          backgroundColor="#ebebeb"
          className="progress-bar"
        />
      </View>

      {/* 6 Stage Step List */}
      <View className="stages-card">
        <Text className="stages-title">生成步骤</Text>
        <View className="stages-list">
          {GENERATION_STAGES.map((s, idx) => {
            let itemStatus: 'done' | 'active' | 'pending' = 'pending';
            if (status?.status === 'succeeded' || idx < activeIndex) {
              itemStatus = 'done';
            } else if (idx === activeIndex && !isFailed) {
              itemStatus = 'active';
            }

            return (
              <View key={s.key} className={`stage-item stage-item--${itemStatus}`}>
                <View className="stage-item__dot-col">
                  <View className="stage-item__dot">
                    {itemStatus === 'done' ? (
                      <Text className="dot-icon">✓</Text>
                    ) : itemStatus === 'active' ? (
                      <View className="dot-spinner" />
                    ) : (
                      <Text className="dot-number">{idx + 1}</Text>
                    )}
                  </View>
                  {idx < GENERATION_STAGES.length - 1 && <View className="stage-item__line" />}
                </View>

                <View className="stage-item__content">
                  <View className="stage-item__header">
                    <Text className="stage-item__name">{s.label}</Text>
                    <Text className="stage-item__tag">
                      {itemStatus === 'done'
                        ? '已完成'
                        : itemStatus === 'active'
                        ? '进行中...'
                        : '等待中'}
                    </Text>
                  </View>
                  <Text className="stage-item__desc">{s.desc}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* Error Actions */}
      {isFailed && (
        <View className="error-actions">
          {retryable && (
            <Button
              className="action-btn action-btn--primary"
              loading={retrying}
              disabled={retrying}
              onClick={handleRetry}
            >
              重新生成
            </Button>
          )}
          <Button
            className="action-btn action-btn--secondary"
            onClick={handleBackToForm}
          >
            返回修改要求
          </Button>
        </View>
      )}

      {/* Inspiring Bottom Note */}
      {!isFailed && (
        <View className="tips-box">
          <Text className="tips-title">💡 贴心小贴士</Text>
          <Text className="tips-content">
            AI 正在综合高德地理真实数据、当地天气以及你的个人偏好进行最优路线组合，通常需要 5～15 秒，请稍候...
          </Text>
        </View>
      )}
    </View>
  );
}

