import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { HttpWechatProvider } from './providers/wechat/wechat.provider.js';

async function main() {
  const config = loadConfig();
  const database = createDatabase(config.databaseUrl);
  const wechatProvider = new HttpWechatProvider({
    appId: config.wechatAppId ?? '',
    appSecret: config.wechatAppSecret ?? ''
  });

  const app = buildApp(
    {
      logger: {
        redact: {
          paths: ['req.headers.authorization', 'req.body.code', 'data.token'],
          censor: '***'
        }
      }
    },
    { database, wechatProvider, config }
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
