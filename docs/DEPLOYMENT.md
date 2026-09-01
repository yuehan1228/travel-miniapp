# 生产部署与运维指南 (Production Deployment Guide)

> 本文档规范 AI 旅游攻略微信小程序服务端的生产环境部署、数据库迁移、服务健康检查、滚动更新与回滚运维流程。

---

## 1. 部署架构概述

```
                          [ 微信客户端 / MiniApp ]
                                     │ HTTPS
                                     ▼
                   [ Nginx 反向代理 / 负载均衡网关 (SSL) ]
                                     │
                 ┌───────────────────┴───────────────────┐
                 ▼                                       ▼
    [ Docker 容器节点 A (port 3000) ]        [ Docker 容器节点 B (port 3000) ]
    - Fastify API Server                    - Fastify API Server
    - Non-Root 用户 (node)                   - Non-Root 用户 (node)
    - Healthcheck (/api/v1/health/live)     - Healthcheck (/api/v1/health/live)
                 └───────────────────┬───────────────────┘
                                     │ TCP 连接池 (pg pool)
                                     ▼
                         [ PostgreSQL 16 数据库 ]
                         - 主库 + 自动日常备份 (pg_dump)
                         - Drizzle Migration 版本受控
```

---

## 2. 生产环境变量配置与注入

所有敏感 Secret **严禁硬编码在代码或镜像中**，必须在宿主机部署环境（如 Docker Compose、Kubernetes Secret、云平台环境变量管理器）中安全注入：

| 环境变量名 | 必填 | 生产默认/建议值 | 说明 |
|---|:---:|---|---|
| `NODE_ENV` | 是 | `production` | 启用生产优化模式 |
| `PORT` | 是 | `3000` | 容器监听端口 |
| `HOST` | 是 | `0.0.0.0` | 容器监听地址 |
| `DATABASE_URL` | 是 | `postgres://user:pwd@db_host:5432/travel_miniapp` | PostgreSQL 16 连接串 |
| `JWT_SECRET` | 是 | *强随机字符串 (≥32字节)* | 用户 JWT 签名密钥（严禁使用默认值） |
| `JWT_EXPIRES_IN_SECONDS` | 否 | `604800` | Token 有效期（秒，代码默认 7 天） |
| `WECHAT_APP_ID` | 是 | `wx_prod_app_id` | 微信小程序 AppID |
| `WECHAT_APP_SECRET`| 是 | `wx_prod_app_secret` | 微信小程序 AppSecret |
| `AMAP_API_KEY` | 是 | `amap_prod_web_key` | 高德开放平台 Web 服务 Key |
| `QWEATHER_API_KEY` | 是 | `qweather_prod_key` | 和风天气 Web API Key |
| `LLM_API_KEY` | 是 | `sk-prod-xxxx` | 大模型 API Key (DeepSeek/OpenAI compatible) |
| `LLM_BASE_URL` | 否 | `https://api.deepseek.com` | 大模型 Base URL |
| `LLM_MODEL` | 否 | `deepseek-chat` | 大模型 Model ID |
| `RATE_LIMIT_LOGIN_MAX` / `RATE_LIMIT_GENERATE_MAX` / `RATE_LIMIT_POI_MAX` / `RATE_LIMIT_WEATHER_MAX` / `RATE_LIMIT_GLOBAL_MAX` | 否 | 无 | 分接口与全局限流阈值；当前发布审查确认服务尚未注册限流插件，配置暂不生效 |
| `RATE_LIMIT_WINDOW_MS` | 否 | 无 | 限流时间窗口；同上，需在限流插件接入后才生效 |

---

## 3. 容器镜像构建与运行

### 3.1 本地与 CI 镜像构建
在项目根目录下执行标准 Docker 构建命令：
```bash
docker build -f apps/server/Dockerfile -t travel-miniapp-server:latest .
```

### 3.2 容器安全基线
- **Non-Root 运行**：镜像以内置系统非 root 用户 `USER node`（UID 1000）执行，防范提权逃逸。
- **多阶段极简产物**：构建产物通过 `pnpm deploy` 隔离，不包含开发阶段依赖、测试代码与调试工具。
- **内置健康检查**：Dockerfile 声明标准健康检查探针：
  ```dockerfile
  HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/api/v1/health/live || exit 1
  ```

### 3.3 生产单机 Docker Compose 快速启动
```bash
# 1. 复制并填充生产环境变量
cp .env.example .env.production
# 编辑 .env.production 填入正式 Key

# 2. 启动服务 (包含 postgres 数据库与 server 容器)
docker compose --env-file .env.production up -d
```

---

## 4. 数据库迁移与上线流程 (Migration Protocol)

为确保高可用，数据库变更遵循 **“向前兼容（Backward-Compatible）、先迁移后发布”** 原则：

### 4.1 迁移执行步骤
1. **备份数据库**：在执行任何变更前触发物理/逻辑快照：
   ```bash
   pg_dump -Fc -U travel_app -h db_host travel_miniapp > backup_$(date +%Y%m%d_%H%M%S).dump
   ```
2. **执行 Drizzle 迁移**：
   ```bash
   pnpm --filter @travel-miniapp/server db:migrate
   ```
3. **验证迁移状态**：检查 `drizzle.__drizzle_migrations` 表记录，确认迁移无报错。

### 4.2 零停机滚动更新流程 (Rolling Update)
1. 数据库迁移完成后，启动新版本容器（Container V2）。
2. 等待新版本容器健康探针 `GET /api/v1/health/ready` 返回 HTTP 200。
3. Nginx / 负载均衡器切换流量至 Container V2。
4. 优雅停止并下线旧版本容器（Container V1）。

---

## 5. 回滚边界与灾备流程 (Rollback & Disaster Recovery)

### 5.1 回滚分级策略

| 故障级别 | 故障现象 | 处理策略 | 回滚耗时 |
|---|---|---|:---:|
| **P1 级：应用层严重缺陷** | 新版本 API 异常报错，但数据库结构未损坏 | **快速容器镜像回退**：将容器版本切回上一版本 Tag，无需变动数据库。 | < 1 分钟 |
| **P2 级：数据迁移兼容性破坏** | 新增字段导致旧应用异常，或索引冲突 | **双向兼容补丁回退**：应用对应的反向兼容迁移脚本。 | < 5 分钟 |
| **P0 级：数据污染与不可逆损坏** | 发生逻辑误删或严重坏死数据 | **数据库点对点恢复 (PITR)**：停止应用写入，恢复最新的 `backup.dump` 快照。 | ~ 15-30 分钟 |

### 5.2 数据库快照恢复命令
```bash
# 停止当前应用容器
docker compose stop server

# 从备份快照完整恢复
pg_restore -c -U travel_app -d travel_miniapp backup_20260901_100000.dump

# 启动稳定版本容器
docker compose start server
```

---

## 6. 服务健康监测与告警 (Observability)

服务端内置符合云原生标准的健康监控探针：

1. **存活探针 (Liveness Probe)**：`GET /api/v1/health/live`
   - 返回 HTTP 200 `{ data: { status: "ok" }, requestId }` 表示进程正常存活。
2. **就绪探针 (Readiness Probe)**：`GET /api/v1/health/ready`
   - 返回 HTTP 200 `{ data: { status: "ok" }, requestId }` 表示已与 PostgreSQL 成功建立通信，可接收外部流量。
   - 数据库连接中断时返回 HTTP 503，响应使用统一错误信封且不暴露连接信息。

3. **日志与脱敏**：
   - 生产环境统一输出标准 JSON 格式日志，已自动通过 `maskSensitiveContext` 脱敏用户手机号、身份证、密钥等私密信息。
