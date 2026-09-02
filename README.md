# AI 旅游攻略微信小程序 (AI Travel Miniapp)

> 基于多源事实数据（高德地图、和风天气）与大语言模型结构化输出的端到端可执行旅游攻略微信小程序。

---

## 1. 项目概述

用户仅需输入目的地、出行日期、偏好、节奏与人数，即可一键生成包含吃、住、玩、行、每日天气、时间表、预算与注意事项的高质量可执行旅游攻略。

### 核心设计原则
1. **少输入**：基础表单即可生成，补充要求为可选。
2. **真数据**：地点、地址、坐标、营业时间、距离和路线来自第三方数据源（高德地图、和风天气），AI 绝不虚构事实。
3. **能执行**：时间线不冲突、少折返、考虑天气与营业时间、提供相邻点真实交通耗时。
4. **强韧性**：具备完善的超时控制、指数退避重试、stale 缓存降级与数据来源标注。
5. **安全与隐私**：API Key 仅留存于服务端，日志全面脱敏，客户端零密钥暴露。

---

## 2. 仓库架构

本项目采用 `pnpm workspace` 组织的轻量级 Monorepo：

```text
travel-miniapp/
├─ apps/
│  ├─ miniapp/             # 微信小程序端 (Taro 4 + React + TypeScript + Sass)
│  │  ├─ src/pages/        # 页面 (index, generating, trip-detail, place-detail, trips, profile)
│  │  ├─ src/components/   # 通用组件 (Timeline, DetailsCard, TripSummaryCard 等)
│  │  └─ src/services/     # API 通信与平台能力封装
│  └─ server/              # 后端 API 服务 (Node.js 24 + Fastify + PostgreSQL + Drizzle)
│     ├─ src/modules/      # 业务模块 (auth, trips, weather, pois, routes, ai, favorites)
│     ├─ src/providers/    # 第三方适配器 (amap, qweather, wechat, openai_compatible)
│     ├─ src/worker/       # 异步任务工作流与审计日志
│     └─ test/             # 自动化测试套件 (单元测试、集成测试、韧性与安全合规测试)
├─ packages/
│  └─ schemas/             # 共享运行时 JSON Schema (TypeBox) 与 TypeScript 类型定义
├─ docs/                   # 架构设计、开发计划与合规文档
│  ├─ DEVELOPMENT_PLAN.md  # 项目基准计划与任务进度
│  ├─ PRIVACY.md           # 隐私政策与数据使用规范
│  └─ THIRD_PARTY_DATA.md  # 第三方数据源授权与使用条款
├─ .env.example            # 环境变量示例与配置说明
├─ package.json            # 工作区根配置
└─ README.md
```

---

## 3. 快速上手

### 3.1 前置条件
- **Node.js**: 24.x LTS
- **pnpm**: 11.x
- **PostgreSQL**: 16.x 或兼容版本

### 3.2 环境配置与 Secret 管理
1. 本地直接运行服务端时，复制服务端环境变量模板：
   ```sh
   cp apps/server/.env.example apps/server/.env
   ```
2. 在 `.env` 中按需配置数据库连接与各服务凭证：
   - `DATABASE_URL`：PostgreSQL 数据库连接字符串
   - `JWT_SECRET`：至少 32 字符的高熵会话密钥（生产环境强制校验非弱口令）
   - `AMAP_API_KEY`：高德开放平台 Web 服务 API Key（仅服务端使用）
   - `QWEATHER_API_KEY`：和风天气 Web API Key（仅服务端使用）
   - `LLM_API_KEY`：大模型 API Key（OpenAI / DeepSeek / 兼容接口）
   - `WECHAT_APP_ID` / `WECHAT_APP_SECRET`：微信小程序后台凭证

> **安全提示**：`.env` 包含敏感密钥，已加入 `.gitignore`，严禁提交到代码仓库。

### 3.3 安装依赖与数据库迁移
```sh
# 安装依赖
pnpm install

# 执行后端数据库迁移（读取 apps/server/.env）
pnpm --dir apps/server run db:migrate
```

### 3.4 启动与构建
```sh
# 后端服务本地运行（当前未提供 watch/dev 脚本）
pnpm --dir apps/server run build
pnpm --dir apps/server run start

# 小程序端编译为微信小程序包 (并在微信开发者工具中打开 apps/miniapp/dist)
pnpm --dir apps/miniapp run dev
```

---

## 4. 测试、性能基准与持续集成 (CI)

本工作区集成自动化测试、类型检查、生成性能基准与 GitHub Actions CI 流水线：

```sh
# 运行全工作区类型检查
pnpm typecheck

# 运行全工作区单元与集成测试
pnpm test

# 运行生成性能基准测试
pnpm --filter @travel-miniapp/server run test:perf

# 构建生产产物
pnpm build
```

- **生成性能与成本基线**：详见 [docs/PERFORMANCE_BASELINE.md](docs/PERFORMANCE_BASELINE.md)
- **GitHub Actions CI 配置**：详见 [.github/workflows/ci.yml](.github/workflows/ci.yml)

---

## 5. 生产部署与容器化

服务端提供多阶段极简 Dockerfile 及 Docker Compose 编排支持：

```sh
# 1. 容器构建
docker build -f apps/server/Dockerfile -t travel-miniapp-server:latest .

# 2. 一键启动数据库与后端容器
docker compose --env-file .env up -d
```

- **生产部署与运维指南**（含受控版本切换、回滚与灾备）：详见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

---

## 6. 合规与文档索引

- **生产部署与运维指南**：详见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **生成性能与成本基线**：详见 [docs/PERFORMANCE_BASELINE.md](docs/PERFORMANCE_BASELINE.md)
- **用户隐私与数据收集**：详见 [docs/PRIVACY.md](docs/PRIVACY.md)
- **第三方数据源授权与展示条款**：详见 [docs/THIRD_PARTY_DATA.md](docs/THIRD_PARTY_DATA.md)
- **开发与执行规划**：详见 [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)
