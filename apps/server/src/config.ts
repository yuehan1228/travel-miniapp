export interface ServerConfig {
  host: string;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  wechatAppId?: string;
  wechatAppSecret?: string;
  qweatherApiKey?: string;
  qweatherApiHost?: string;
  amapApiKey?: string;
  amapApiHost?: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`Missing required configuration: ${name}`);
  }

  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(required(env, 'PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const jwtExpiresIn = env.JWT_EXPIRES_IN_SECONDS ? Number(env.JWT_EXPIRES_IN_SECONDS) : 7 * 24 * 3600;
  if (!Number.isInteger(jwtExpiresIn) || jwtExpiresIn < 1) {
    throw new Error('JWT_EXPIRES_IN_SECONDS must be a positive integer');
  }

  return {
    host: required(env, 'HOST'),
    port,
    databaseUrl: required(env, 'DATABASE_URL'),
    jwtSecret: required(env, 'JWT_SECRET'),
    jwtExpiresInSeconds: jwtExpiresIn,
    wechatAppId: env.WECHAT_APP_ID,
    wechatAppSecret: env.WECHAT_APP_SECRET,
    qweatherApiKey: env.QWEATHER_API_KEY,
    qweatherApiHost: env.QWEATHER_API_HOST,
    amapApiKey: env.AMAP_API_KEY,
    amapApiHost: env.AMAP_API_HOST
  };
}
