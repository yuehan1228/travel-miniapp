import Taro from '@tarojs/taro';
import type { GeoPoint } from '@travel-miniapp/schemas';

export interface OpenLocationParams {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
  scale?: number;
}

/**
 * 校验坐标是否有效（非空且在合法经纬度范围内）
 */
export function isValidCoordinate(location?: GeoPoint | null): boolean {
  if (!location) return false;
  const { latitude, longitude } = location;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  // 经度 [-180, 180], 纬度 [-90, 90]
  if (latitude < -90 || latitude > 90) return false;
  if (longitude < -180 || longitude > 180) return false;
  // 排除 (0, 0) 空坐标占位
  if (latitude === 0 && longitude === 0) return false;
  return true;
}

/**
 * 调用微信小程序原生地图导航能力 wx.openLocation / Taro.openLocation
 * 经纬度参数顺序保证为 latitude 在前，longitude 在后。
 * 客户端不包含任何高德 Web 服务 API Key。
 */
export async function openMapLocation(params: OpenLocationParams): Promise<boolean> {
  const { latitude, longitude, name, address, scale = 16 } = params;

  if (!isValidCoordinate({ latitude, longitude })) {
    throw new Error('暂无有效地理坐标，无法发起导航');
  }

  try {
    await Taro.openLocation({
      latitude,
      longitude,
      name: name || '',
      address: address || '',
      scale
    });
    return true;
  } catch (err: unknown) {
    if (err instanceof Error) {
      throw new Error(`打开地图导航失败: ${err.message}`);
    }
    throw new Error('打开地图导航失败，请检查定位与地图权限');
  }
}

