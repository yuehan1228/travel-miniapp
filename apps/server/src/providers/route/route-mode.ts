import type { TransportMode } from '@travel-miniapp/schemas';

export interface AmapRouteRequestConfig {
  path: string;
  strategy?: string;
  requiresCity: boolean;
}

/**
 * 将项目标准 TransportMode 映射为高德 Web 路线服务 API 端点与策略参数
 */
export function getAmapRouteConfig(mode: TransportMode): AmapRouteRequestConfig {
  switch (mode) {
    case 'walk_transit':
      return {
        path: '/v3/direction/walking',
        requiresCity: false
      };
    case 'public_transit':
      return {
        path: '/v3/direction/transit/integrated',
        strategy: '0', // 0: 最快捷模式 (包含地铁/公交综合换乘)
        requiresCity: true
      };
    case 'taxi':
      return {
        path: '/v3/direction/driving',
        strategy: '0', // 0: 速度优先 (出租车/网约车最快耗时路线)
        requiresCity: false
      };
    case 'driving':
      return {
        path: '/v3/direction/driving',
        strategy: '0', // 0: 速度优先 (自驾最快耗时路线)
        requiresCity: false
      };
    default: {
      const _exhaustive: never = mode;
      throw new Error(`Unsupported transport mode: ${_exhaustive}`);
    }
  }
}

