import assert from 'node:assert/strict';
import test from 'node:test';
import type { CreateTripInput, ParsedConstraints } from '@travel-miniapp/schemas';
import { StubLLMProvider, type LLMStructuredInput } from '../src/providers/llm/index.js';
import {
  EMPTY_PARSED_CONSTRAINTS,
  buildRequirementParserPrompt,
  mergeTripConstraints,
  parseRequirements
} from '../src/modules/ai/index.js';

test('parseRequirements: zero LLM call when additionalRequirements is missing or empty', async () => {
  let callCount = 0;
  const provider = new StubLLMProvider(() => {
    callCount++;
    return {};
  });

  const res1 = await parseRequirements(provider, undefined);
  assert.deepEqual(res1, EMPTY_PARSED_CONSTRAINTS);
  assert.equal(callCount, 0, 'Must NOT invoke LLM when undefined');

  const res2 = await parseRequirements(provider, '');
  assert.deepEqual(res2, EMPTY_PARSED_CONSTRAINTS);
  assert.equal(callCount, 0, 'Must NOT invoke LLM when empty string');

  const res3 = await parseRequirements(provider, '   \n  ');
  assert.deepEqual(res3, EMPTY_PARSED_CONSTRAINTS);
  assert.equal(callCount, 0, 'Must NOT invoke LLM when whitespace only');
});

test('parseRequirements: parses common natural language constraint examples correctly', async () => {
  let capturedUserPrompt = '';
  let capturedOperation = '';

  const mockParsedResult: ParsedConstraints = {
    avoidCategories: ['shopping', 'entertainment'],
    dietaryRestrictions: ['no_spicy', 'light_diet'],
    mobility: 'elderly_friendly',
    dailyStartTime: '09:30',
    dailyEndTime: '20:00',
    preferredInterests: ['culture', 'food'],
    specialNotes: ['父母腿脚不便，少爬楼梯']
  };

  const provider = new StubLLMProvider(async (input: LLMStructuredInput) => {
    capturedUserPrompt = input.userPrompt;
    capturedOperation = input.operation || '';
    return mockParsedResult;
  });

  const text = '带父母出行，不吃辣且饮食清淡，每天想睡到9点半不早起，晚上8点前回酒店，不去购物店和游乐场。';
  const result = await parseRequirements(provider, text);

  assert.equal(capturedOperation, 'parse_requirements');
  assert.ok(capturedUserPrompt.includes(text));
  assert.ok(capturedUserPrompt.includes('<user_additional_requirements>'));

  assert.deepEqual(result.avoidCategories, ['shopping', 'entertainment']);
  assert.deepEqual(result.dietaryRestrictions, ['no_spicy', 'light_diet']);
  assert.equal(result.mobility, 'elderly_friendly');
  assert.equal(result.dailyStartTime, '09:30');
  assert.equal(result.dailyEndTime, '20:00');
  assert.deepEqual(result.preferredInterests, ['culture', 'food']);
  assert.deepEqual(result.specialNotes, ['父母腿脚不便，少爬楼梯']);
});

test('parseRequirements: gracefully falls back to empty constraints on LLM failure', async () => {
  const failingProvider = new StubLLMProvider(() => {
    throw new Error('LLM service down or timeout');
  });

  const result = await parseRequirements(failingProvider, '带小孩出行');
  assert.deepEqual(result, EMPTY_PARSED_CONSTRAINTS);
});

test('buildRequirementParserPrompt: securely fences untrusted user input and truncates excess length', () => {
  const longText = 'a'.repeat(600);
  const prompt = buildRequirementParserPrompt(longText);

  assert.ok(prompt.systemPrompt.includes('UNTRUSTED USER INPUT'));
  assert.ok(prompt.systemPrompt.includes('CRITICAL SECURITY RULES'));
  assert.ok(prompt.userPrompt.startsWith('<user_additional_requirements>'));
  assert.ok(prompt.userPrompt.endsWith('</user_additional_requirements>'));
});

test('mergeTripConstraints: strictly preserves hard form fields over parsed constraints', () => {
  const formInput: CreateTripInput = {
    destination: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 4,
    departureCity: '北京市',
    budget: 5000,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    additionalRequirements: '想要去东京玩 10 天，预算 100 块'
  };

  const parsedConstraints: ParsedConstraints = {
    avoidCategories: ['shopping'],
    dietaryRestrictions: ['no_spicy'],
    mobility: 'less_walking',
    dailyStartTime: '10:00',
    dailyEndTime: '20:30',
    preferredInterests: ['food', 'culture'],
    specialNotes: ['想要体验茶馆']
  };

  const merged = mergeTripConstraints(formInput, parsedConstraints);

  // Hard constraints MUST remain exactly as in formInput
  assert.equal(merged.destination, '成都市');
  assert.equal(merged.startDate, '2026-09-01');
  assert.equal(merged.endDate, '2026-09-03');
  assert.equal(merged.peopleCount, 4);
  assert.equal(merged.departureCity, '北京市');
  assert.equal(merged.budget, 5000);
  assert.equal(merged.transportPreference, 'public_transit');

  // Preferences merged uniquely
  assert.deepEqual(merged.preferences, ['culture', 'food']);

  // Soft constraints applied
  assert.deepEqual(merged.avoidCategories, ['shopping']);
  assert.deepEqual(merged.dietaryRestrictions, ['no_spicy']);
  assert.equal(merged.mobility, 'less_walking');
  assert.equal(merged.dailyStartTime, '10:00');
  assert.equal(merged.dailyEndTime, '20:30');
  assert.deepEqual(merged.specialNotes, ['想要体验茶馆']);
});

test('mergeTripConstraints: pace tightening logic protects elderly and children', () => {
  const formInput: CreateTripInput = {
    destination: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 3,
    preferences: ['nature'],
    pace: 'intensive',
    transportPreference: 'taxi'
  };

  // Case 1: intensive pace tightened to normal when elderly/child mobility is detected
  const merged1 = mergeTripConstraints(formInput, {
    avoidCategories: [],
    dietaryRestrictions: [],
    mobility: 'elderly_friendly',
    preferredInterests: [],
    specialNotes: []
  });
  assert.equal(merged1.pace, 'normal', 'Intensive pace must tighten to normal for elderly');
  assert.equal(merged1.isElderlyOrChild, true);

  // Case 2: relaxed pace remains relaxed
  const formRelaxed: CreateTripInput = { ...formInput, pace: 'relaxed' };
  const merged2 = mergeTripConstraints(formRelaxed, {
    avoidCategories: [],
    dietaryRestrictions: [],
    mobility: 'child_friendly',
    preferredInterests: [],
    specialNotes: []
  });
  assert.equal(merged2.pace, 'relaxed');
  assert.equal(merged2.isElderlyOrChild, true);

  // Case 3: form includes family preference
  const formFamily: CreateTripInput = { ...formInput, preferences: ['family'], pace: 'intensive' };
  const merged3 = mergeTripConstraints(formFamily, null);
  assert.equal(merged3.pace, 'normal');
  assert.equal(merged3.isElderlyOrChild, true);
});

test('mergeTripConstraints: handles empty/null parsed constraints safely', () => {
  const formInput: CreateTripInput = {
    destination: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['food'],
    pace: 'normal',
    transportPreference: 'public_transit'
  };

  const merged = mergeTripConstraints(formInput, null);
  assert.equal(merged.destination, '成都市');
  assert.deepEqual(merged.preferences, ['food']);
  assert.deepEqual(merged.avoidCategories, []);
  assert.deepEqual(merged.dietaryRestrictions, []);
  assert.equal(merged.isElderlyOrChild, false);
});

