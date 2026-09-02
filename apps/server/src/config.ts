export type LLMStructuredOutputMode = 'json_schema' | 'json_object';
export type LLMReasoningEffort = 'low' | 'medium' | 'high';

export interface ServerConfig {
  host: string;
  port: number;
  nodeEnv?: string;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  wechatAppId?: string;
  wechatAppSecret?: string;
  qweatherApiKey?: string;
  qweatherApiHost?: string;
  qweatherForecastDays: 3 | 7 | 10 | 15 | 30;
  amapApiKey?: string;
  amapApiHost?: string;
  llmApiKey?: string;
  llmBaseUrl?: string;
  llmModel?: string;
  llmStructuredOutputMode?: LLMStructuredOutputMode;
  llmTimeoutMs?: number;
  llmMaxRetries?: number;
  llmMaxTokens?: number;
  llmThinkingMode?: 'enabled' | 'disabled';
  llmReasoningEffort?: LLMReasoningEffort;
  rateLimitLoginMax?: number;
  rateLimitGenerateMax?: number;
  rateLimitPoiMax?: number;
  rateLimitWeatherMax?: number;
  rateLimitGlobalMax?: number;
  rateLimitWindowMs?: number;
}

const WEAK_JWT_SECRETS = new Set([
  'secret',
  'jwt_secret',
  'change_me',
  'changeme',
  '123456',
  'password',
  'development',
  'test',
  'admin',
  'default',
  '12345678',
  'qwerty'
]);

function isWeakSecret(secret: string): boolean {
  const normalized = secret.toLowerCase().trim();
  if (normalized.length < 32) return true;
  if (WEAK_JWT_SECRETS.has(normalized)) return true;
  const clean = normalized.replace(/[^a-z0-9]/g, '');
  const weakWords = ['password', 'changeme', 'secret', 'jwtsecret', '123456', 'admin', 'development', 'qwerty'];
  if (weakWords.some((w) => clean.split(w).join('').length === 0)) return true;
  return false;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`Missing required configuration: ${name}`);
  }

  return value;
}

function optionalPositiveInteger(env: NodeJS.ProcessEnv, name: string): number | undefined {
  const value = env[name];
  if (value === undefined || value === '') return undefined;

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(required(env, 'PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const host = required(env, 'HOST');
  const databaseUrl = required(env, 'DATABASE_URL');
  const jwtSecret = required(env, 'JWT_SECRET');

  const jwtExpiresIn = env.JWT_EXPIRES_IN_SECONDS ? Number(env.JWT_EXPIRES_IN_SECONDS) : 7 * 24 * 3600;
  if (!Number.isInteger(jwtExpiresIn) || jwtExpiresIn < 1) {
    throw new Error('JWT_EXPIRES_IN_SECONDS must be a positive integer');
  }

  const nodeEnv = env.NODE_ENV ?? 'development';
  if (nodeEnv === 'production') {
    if (jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in production');
    }
    if (isWeakSecret(jwtSecret)) {
      throw new Error('JWT_SECRET must not use weak default value in production');
    }
  }

  const rawStructuredOutputMode = env.LLM_STRUCTURED_OUTPUT_MODE ?? 'json_schema';
  if (rawStructuredOutputMode !== 'json_schema' && rawStructuredOutputMode !== 'json_object') {
    throw new Error('LLM_STRUCTURED_OUTPUT_MODE must be either "json_schema" or "json_object"');
  }
  const llmStructuredOutputMode = rawStructuredOutputMode as LLMStructuredOutputMode;

  const qweatherForecastDays = Number(env.QWEATHER_FORECAST_DAYS ?? '30');
  if (![3, 7, 10, 15, 30].includes(qweatherForecastDays)) {
    throw new Error('QWEATHER_FORECAST_DAYS must be one of 3, 7, 10, 15, or 30');
  }

  let llmTimeoutMs: number | undefined;
  if (env.LLM_TIMEOUT_MS !== undefined && env.LLM_TIMEOUT_MS !== '') {
    const parsed = Number(env.LLM_TIMEOUT_MS);
    if (!Number.isInteger(parsed) || parsed < 10000 || parsed > 300000) {
      throw new Error('LLM_TIMEOUT_MS must be an integer between 10000 and 300000');
    }
    llmTimeoutMs = parsed;
  }

  let llmMaxRetries: number | undefined;
  if (env.LLM_MAX_RETRIES !== undefined && env.LLM_MAX_RETRIES !== '') {
    const parsed = Number(env.LLM_MAX_RETRIES);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2) {
      throw new Error('LLM_MAX_RETRIES must be an integer between 0 and 2');
    }
    llmMaxRetries = parsed;
  }

  let llmMaxTokens: number | undefined;
  if (env.LLM_MAX_TOKENS !== undefined && env.LLM_MAX_TOKENS !== '') {
    const parsed = Number(env.LLM_MAX_TOKENS);
    if (!Number.isInteger(parsed) || parsed < 512 || parsed > 16384) {
      throw new Error('LLM_MAX_TOKENS must be an integer between 512 and 16384');
    }
    llmMaxTokens = parsed;
  }

  let llmThinkingMode: 'enabled' | 'disabled' | undefined;
  if (env.LLM_THINKING_MODE !== undefined && env.LLM_THINKING_MODE !== '') {
    if (env.LLM_THINKING_MODE !== 'enabled' && env.LLM_THINKING_MODE !== 'disabled') {
      throw new Error('LLM_THINKING_MODE must be either "enabled" or "disabled"');
    }
    llmThinkingMode = env.LLM_THINKING_MODE;
  }

  let llmReasoningEffort: LLMReasoningEffort | undefined;
  if (env.LLM_REASONING_EFFORT !== undefined && env.LLM_REASONING_EFFORT !== '') {
    if (!['low', 'medium', 'high'].includes(env.LLM_REASONING_EFFORT)) {
      throw new Error('LLM_REASONING_EFFORT must be one of "low", "medium", or "high"');
    }
    llmReasoningEffort = env.LLM_REASONING_EFFORT as LLMReasoningEffort;
  }

  return {
    host,
    port,
    nodeEnv,
    databaseUrl,
    jwtSecret,
    jwtExpiresInSeconds: jwtExpiresIn,
    wechatAppId: env.WECHAT_APP_ID,
    wechatAppSecret: env.WECHAT_APP_SECRET,
    qweatherApiKey: env.QWEATHER_API_KEY,
    qweatherApiHost: env.QWEATHER_API_HOST,
    qweatherForecastDays: qweatherForecastDays as ServerConfig['qweatherForecastDays'],
    amapApiKey: env.AMAP_API_KEY,
    amapApiHost: env.AMAP_API_HOST,
    llmApiKey: env.LLM_API_KEY || env.OPENAI_API_KEY,
    llmBaseUrl: env.LLM_BASE_URL || env.OPENAI_BASE_URL,
    llmModel: env.LLM_MODEL || env.OPENAI_MODEL,
    llmStructuredOutputMode,
    llmTimeoutMs,
    llmMaxRetries,
    llmMaxTokens,
    llmThinkingMode,
    llmReasoningEffort,
    rateLimitLoginMax: optionalPositiveInteger(env, 'RATE_LIMIT_LOGIN_MAX'),
    rateLimitGenerateMax: optionalPositiveInteger(env, 'RATE_LIMIT_GENERATE_MAX'),
    rateLimitPoiMax: optionalPositiveInteger(env, 'RATE_LIMIT_POI_MAX'),
    rateLimitWeatherMax: optionalPositiveInteger(env, 'RATE_LIMIT_WEATHER_MAX'),
    rateLimitGlobalMax: optionalPositiveInteger(env, 'RATE_LIMIT_GLOBAL_MAX'),
    rateLimitWindowMs: optionalPositiveInteger(env, 'RATE_LIMIT_WINDOW_MS')
  };
}
