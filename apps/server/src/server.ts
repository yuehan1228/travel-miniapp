import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { HttpWechatProvider } from './providers/wechat/wechat.provider.js';
import { QWeatherProvider } from './providers/weather/qweather.provider.js';
import { StubWeatherProvider } from './providers/weather/weather-provider.js';
import { AMapProvider } from './providers/map/amap.provider.js';
import { StubMapProvider } from './providers/map/map-provider.js';

async function main() {
  const config = loadConfig();
  const database = createDatabase(config.databaseUrl);
  const wechatProvider = new HttpWechatProvider({
    appId: config.wechatAppId ?? '',
    appSecret: config.wechatAppSecret ?? ''
  });
  const weatherProvider = config.qweatherApiKey
    ? new QWeatherProvider({
        apiKey: config.qweatherApiKey,
        apiHost: config.qweatherApiHost
      })
    : new StubWeatherProvider();
  const mapProvider = config.amapApiKey
    ? new AMapProvider({
        apiKey: config.amapApiKey,
        apiHost: config.amapApiHost
      })
    : new StubMapProvider();

  const app = buildApp(
    {
      logger: {
        redact: {
          paths: ['req.headers.authorization', 'req.body.code', 'data.token'],
          censor: '***'
        }
      }
    },
    { database, wechatProvider, weatherProvider, config }
  );

  const shutdown = async () => {
    await app.close();
    await database.close();
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    await shutdown();
    throw error;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Server failed to start');
  process.exitCode = 1;
});
