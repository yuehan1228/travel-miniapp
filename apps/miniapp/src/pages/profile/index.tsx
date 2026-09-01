import { useCallback, useEffect, useState } from 'react';
import Taro, { useDidShow } from '@tarojs/taro';
import { Button, Text, View } from '@tarojs/components';
import { listUserTrips } from '../../services/trip.ts';
import './index.scss';

export default function ProfilePage() {
  const [tripCount, setTripCount] = useState<number | null>(null);
  const [favoriteCount, setFavoriteCount] = useState<number | null>(null);

  const fetchStats = useCallback(async () => {
    try {
      const [allRes, favRes] = await Promise.all([
        listUserTrips({ limit: 50 }),
        listUserTrips({ limit: 50, favorite: true })
      ]);
      setTripCount((allRes.items || []).length);
      setFavoriteCount((favRes.items || []).length);
    } catch {
      // 忽略非关键统计失败
    }
  }, []);

  useDidShow(() => {
    fetchStats();
  });

  const goToTrips = () => {
    Taro.navigateTo({
      url: '/pages/trips/index'
    });
  };

  const goToHome = () => {
    Taro.reLaunch({
      url: '/pages/index/index'
    });
  };

  return (
    <View className="profile-page-container">
      {/* User Header */}
      <View className="user-card">
        <View className="avatar-box">
          <Text className="avatar-icon">👤</Text>
        </View>
        <View className="user-info">
          <Text className="user-name">旅行探索者</Text>
          <Text className="user-desc">开启专属于你的智能旅程规划</Text>
        </View>
      </View>

      {/* Action Menu */}
      <View className="menu-group">
        <View className="menu-item" onClick={goToTrips}>
          <View className="menu-item-left">
            <Text className="menu-icon">🗺️</Text>
            <Text className="menu-title">我的攻略</Text>
          </View>
          <View className="menu-item-right">
            {tripCount !== null && (
              <Text className="menu-badge">{tripCount} 篇</Text>
            )}
            <Text className="menu-arrow">›</Text>
          </View>
        </View>

        <View className="menu-item" onClick={goToTrips}>
          <View className="menu-item-left">
            <Text className="menu-icon">⭐</Text>
            <Text className="menu-title">我的收藏</Text>
          </View>
          <View className="menu-item-right">
            {favoriteCount !== null && (
              <Text className="menu-badge">{favoriteCount} 篇</Text>
            )}
            <Text className="menu-arrow">›</Text>
          </View>
        </View>

        <View className="menu-item" onClick={goToHome}>
          <View className="menu-item-left">
            <Text className="menu-icon">✨</Text>
            <Text className="menu-title">新建定制行程</Text>
          </View>
          <View className="menu-item-right">
            <Text className="menu-arrow">›</Text>
          </View>
        </View>
      </View>

      {/* App Info & Data Sources Footnote */}
      <View className="app-info-card">
        <Text className="app-info-title">关于 AI 旅游助手</Text>
        <Text className="app-info-desc">
          结合大语言模型深度推理与高德地图权威 POI 路线、和风气象真实数据，为您量身定制省心、可执行的旅游攻略。
        </Text>
        <View className="sources-list">
          <Text className="source-tag">高德地理数据</Text>
          <Text className="source-tag">和风天气</Text>
          <Text className="source-tag">国家气象历史常年值</Text>
        </View>
      </View>
    </View>
  );
}

