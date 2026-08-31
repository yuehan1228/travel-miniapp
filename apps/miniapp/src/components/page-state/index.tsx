import React from 'react';
import { Button, Text, View } from '@tarojs/components';
import './index.scss';

export type PageStateType = 'loading' | 'empty' | 'error' | 'offline';

export interface PageStateProps {
  state: PageStateType;
  title?: string;
  description?: string;
  icon?: string;
  loadingText?: string;
  onRetry?: () => void;
  retryText?: string;
  onSecondary?: () => void;
  secondaryText?: string;
  children?: React.ReactNode;
}

const DEFAULT_CONFIG: Record<PageStateType, { icon: string; title: string; desc: string }> = {
  loading: {
    icon: '⏳',
    title: '正在加载中',
    desc: '请稍候...'
  },
  empty: {
    icon: '📭',
    title: '暂无数据',
    desc: '暂未发现相关内容'
  },
  error: {
    icon: '⚠️',
    title: '加载失败',
    desc: '网络或服务暂时异常，请稍后重试'
  },
  offline: {
    icon: '📶',
    title: '网络连接已断开',
    desc: '请检查您的移动网络或 Wi-Fi 连接后重试'
  }
};

export function PageState({
  state,
  title,
  description,
  icon,
  loadingText = '正在加载...',
  onRetry,
  retryText = '重新加载',
  onSecondary,
  secondaryText = '返回首页',
  children
}: PageStateProps) {
  const config = DEFAULT_CONFIG[state] || DEFAULT_CONFIG.error;

  const displayIcon = icon || config.icon;
  const displayTitle = title || config.title;
  const displayDesc = description || config.desc;

  if (state === 'loading') {
    return (
      <View className="page-state-wrapper">
        <View className="skeleton-card">
          <View className="skeleton-line skeleton-line--title" />
          <View className="skeleton-line skeleton-line--subtitle" />
          <View className="skeleton-line skeleton-line--text" />
          <View className="skeleton-line skeleton-line--text" />
        </View>
        <Text className="loading-hint-text">{loadingText}</Text>
      </View>
    );
  }

  return (
    <View className="page-state-wrapper">
      <View className={`state-card state-card--${state}`}>
        <View className="state-icon-wrap">
          <Text className="state-icon">{displayIcon}</Text>
        </View>
        <Text className="state-title">{displayTitle}</Text>
        {displayDesc && <Text className="state-desc">{displayDesc}</Text>}

        {children}

        {(onRetry || onSecondary) && (
          <View className="state-btn-group">
            {onRetry && (
              <Button className="state-action-btn state-action-btn--primary" onClick={onRetry}>
                {retryText}
              </Button>
            )}
            {onSecondary && (
              <Button className="state-action-btn state-action-btn--secondary" onClick={onSecondary}>
                {secondaryText}
              </Button>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

