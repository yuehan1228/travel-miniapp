import assert from 'node:assert/strict';
import test from 'node:test';
import type { AccommodationSuggestion, BudgetSummary, WeatherInfo } from '@travel-miniapp/schemas';
import { BUDGET_TIER_LABELS } from '../src/components/accommodation-card/format.ts';
import { calculatePerPersonBudget } from '../src/components/budget-summary/format.ts';
import { formatTemperatureRange, WEATHER_TYPE_CONFIG } from '../src/components/weather-card/format.ts';

test('AccommodationCard format: maps budget tiers and configuration correctly', () => {
  assert.equal(BUDGET_TIER_LABELS.economy.label, '经济实惠');
  assert.equal(BUDGET_TIER_LABELS.comfort.label, '舒适优选');
  assert.equal(BUDGET_TIER_LABELS.luxury.label, '品质奢华');
  assert.equal(BUDGET_TIER_LABELS.unspecified.label, '推荐商圈');
});

test('BudgetSummaryCard format: calculates per-person budget accurately with fallback', () => {
  const budgetWithPerPerson: BudgetSummary = {
    totalEstimatedCny: 3600,
    currency: 'CNY',
    perPersonEstimatedCny: 1800,
    categories: [
      { category: '餐饮', estimatedCostCny: 1200, description: '正餐与特色小吃' },
      { category: '门票', estimatedCostCny: 800, description: '核心景点门票' }
    ]
  };
  assert.equal(calculatePerPersonBudget(budgetWithPerPerson, 2), 1800);

  const budgetWithoutPerPerson: BudgetSummary = {
    totalEstimatedCny: 3000,
    currency: 'CNY',
    categories: []
  };
  assert.equal(calculatePerPersonBudget(budgetWithoutPerPerson, 3), 1000);
});

test('WeatherCard format: formats temperature ranges and weather type labels', () => {
  assert.equal(WEATHER_TYPE_CONFIG.forecast.label, '实时预报');
  assert.equal(WEATHER_TYPE_CONFIG.climate_reference.label, '常年气候参考（非预报）');
  assert.equal(WEATHER_TYPE_CONFIG.unavailable.label, '天气暂不可用');

  assert.equal(formatTemperatureRange(18, 26), '18° ~ 26°C');
  assert.equal(formatTemperatureRange(null, 25), '25°C');
  assert.equal(formatTemperatureRange(15, null), '15°C');
  assert.equal(formatTemperatureRange(null, null), '暂无温度数据');
});

