import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { HttpWechatProvider } from './providers/wechat/wechat.provider.js';
import { QWeatherProvider } from './providers/weather/qweather.provider.js';
import { StubWeatherProvider } from './providers/weather/weather-provider.js';
import { AMapProvider } from './providers/map/amap.provider.js';
import { StubMapProvider } from './providers/map/map-provider.js';
import { AMapRouteProvider } from './providers/route/amap-route.provider.js';
import { OpenAICompatibleProvider } from './providers/llm/openai-compatible.provider.js';
import { WeatherRepository } from './modules/weather/weather.repository.js';
import { WeatherService } from './modules/weather/weather.service.js';
import { PoiRepository } from './modules/pois/poi.repository.js';
import { PoiService } from './modules/pois/poi.service.js';
import { JobRepository } from './worker/job.repository.js';
import { AiLogRepository } from './logging/ai-log.repository.js';
import { GenerationWorker } from './worker/worker.js';
import { WorkerLifecycleManager } from './worker/worker-lifecycle.js';
import { TripVersionService } from './modules/trips/trip-version.service.js';
import { FavoriteService } from './modules/favorites/favorite.service.js';
import { maskSensitiveData } from './logging/logger.js';

async function main() {
  const config = loadConfig();

  if (config.nodeEnv === 'production') {
    const missing: string[] = [];
    if (!config.amapApiKey) missing.push('AMAP_API_KEY');
    if (!config.qweatherApiKey) missing.push('QWEATHER_API_KEY');
    if (!config.llmApiKey) missing.push('LLM_API_KEY');
    if (!config.wechatAppId) missing.push('WECHAT_APP_ID');
    if (!config.wechatAppSecret) missing.push('WECHAT_APP_SECRET');

    if (missing.length > 0) {
      throw new Error(`Production startup aborted: missing required provider credentials [${missing.join(', ')}]`);
    }
  }

  const database = createDatabase(config.databaseUrl);

  const wechatProvider = new HttpWechatProvider({
    appId: config.wechatAppId ?? '',
    appSecret: config.wechatAppSecret ?? ''
  });

  const weatherProvider = config.qweatherApiKey
    ? new QWeatherProvider({
        apiKey: config.qweatherApiKey,
        apiHost: config.qweatherApiHost,
        forecastDays: config.qweatherForecastDays
      })
    : new StubWeatherProvider();

  const mapProvider = config.amapApiKey
    ? new AMapProvider({
        apiKey: config.amapApiKey,
        apiHost: config.amapApiHost
      })
    : new StubMapProvider();

  const routeProvider = config.amapApiKey
    ? new AMapRouteProvider({
        apiKey: config.amapApiKey,
        apiHost: config.amapApiHost
      })
    : undefined;

  const llmProvider = config.llmApiKey
    ? new OpenAICompatibleProvider({
        apiKey: config.llmApiKey,
        baseUrl: config.llmBaseUrl,
        model: config.llmModel,
        structuredOutputMode: config.llmStructuredOutputMode ?? 'json_schema',
        timeoutMs: config.llmTimeoutMs,
        maxRetries: config.llmMaxRetries,
        maxTokens: config.llmMaxTokens,
        thinkingMode: config.llmThinkingMode,
        reasoningEffort: config.llmReasoningEffort
      })
    : undefined;

  const weatherRepo = new WeatherRepository(database.db);
  const weatherService = new WeatherService(weatherProvider, weatherRepo);

  const poiRepo = new PoiRepository(database.db);
  const poiService = new PoiService(mapProvider, poiRepo);

  const jobRepo = new JobRepository(database.db);
  const aiLogRepo = new AiLogRepository(database.db);
  const tripVersionService = new TripVersionService(database.db);
  const favoriteService = new FavoriteService(database.db);

  let workerLifecycle: WorkerLifecycleManager | null = null;
  if (llmProvider) {
    const generationWorker = new GenerationWorker(
      {
        db: database.db,
        jobRepo,
        aiLogRepo,
        llmProvider,
        mapProvider,
        weatherService,
        routeProvider
      },
      {
        lockTimeoutSeconds: 120,
        maxAttempts: 2
      }
    );

    workerLifecycle = new WorkerLifecycleManager(generationWorker, jobRepo, {
      onError: (err) => console.error('GenerationWorker cycle error:', err)
    });
    workerLifecycle.start();
  }

  const app = buildApp(
    {
      logger: {
        redact: {
          paths: [
            'req.headers.authorization',
            'req.body.code',
            'req.query.shareToken',
            'data.token',
            'data.shareToken'
          ],
          censor: '***'
        },
        serializers: {
          req(request) {
            return {
              method: request.method,
              url: maskSensitiveData(request.url),
              remoteAddress: request.socket?.remoteAddress,
              remotePort: request.socket?.remotePort
            };
          }
        }
      }
    },
    {
      database,
      wechatProvider,
      weatherProvider,
      weatherService,
      mapProvider,
      llmProvider,
      routeProvider,
      poiService,
      favoriteService,
      tripVersionService,
      workerHealthy: () => (workerLifecycle ? workerLifecycle.isHealthy() : true),
      config
    }
  );

  let isShuttingDown = false;
  const shutdown = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    if (workerLifecycle) {
      await workerLifecycle.stop(10_000);
    }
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
