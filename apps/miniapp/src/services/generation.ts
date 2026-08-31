import type {
  GenerateTripResponseData,
  GenerationStage,
  GenerationStatus
} from '@travel-miniapp/schemas';
import { request } from './api.ts';

export interface StageDisplayInfo {
  key: GenerationStage;
  label: string;
  desc: string;
  icon: string;
}

export const GENERATION_STAGES: StageDisplayInfo[] = [
  { key: 'parsing_requirements', label: '解析需求', desc: '提取旅行偏好与个性化软约束', icon: '📝' },
  { key: 'fetching_weather', label: '查询天气', desc: '获取出行期间实时或历史气候参考', icon: '⛅' },
  { key: 'searching_pois', label: '精选地点', desc: '检索并筛选优质景点与特色餐饮', icon: '📍' },
  { key: 'planning_routes', label: '规划路线', desc: '合理分日聚类与相邻路程串联', icon: '🗺️' },
  { key: 'generating_plan', label: 'AI 生成', desc: '深度组织每日沉浸式游玩体验', icon: '✨' },
  { key: 'validating_saving', label: '校验完成', desc: '严格规则校验并保存完整攻略', icon: '✅' }
];

export function getStageDisplayInfo(stage: GenerationStage): StageDisplayInfo {
  const found = GENERATION_STAGES.find((s) => s.key === stage);
  if (found) return found;

  if (stage === 'queued') {
    return { key: 'queued', label: '排队等待', desc: '正在分配生成计算资源', icon: '⏳' };
  }
  if (stage === 'succeeded') {
    return { key: 'succeeded', label: '生成成功', desc: '行程攻略已准备就绪', icon: '🎉' };
  }
  return { key: 'failed', label: '生成未完成', desc: '生成过程中遇到问题', icon: '⚠️' };
}

export function getStageIndex(stage: GenerationStage): number {
  const idx = GENERATION_STAGES.findIndex((s) => s.key === stage);
  if (idx !== -1) return idx;
  if (stage === 'queued') return 0;
  if (stage === 'succeeded') return GENERATION_STAGES.length;
  return -1;
}

export async function startTripGeneration(tripId: string): Promise<GenerateTripResponseData> {
  return request<GenerateTripResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/generate`,
    method: 'POST'
  });
}

export async function getGenerationStatus(tripId: string): Promise<GenerationStatus> {
  return request<GenerationStatus>({
    url: `/trips/${encodeURIComponent(tripId)}/generation-status`,
    method: 'GET'
  });
}

