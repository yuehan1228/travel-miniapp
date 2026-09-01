# Final Verification Report

## 1. Verification Summary

| 项目 | 结果 |
|---|---|
| Git Commit | `2fc3327136427b5f626de0a5e662008dc69553e8` |
| Branch | `main` |
| Node Version | `v24.18.0` |
| pnpm Version | `11.17.0` |
| PostgreSQL Version | `16.15` (`postgres:16-alpine`) |
| Verification Date | `2026-09-01` |
| 基准 | 当前工作区实际代码（包含大量未提交变更），不是历史 TASK 的 DONE 声明 |
| 最终结论 | **NOT_READY_FOR_RELEASE** |

本轮从项目基准重新开始，完整读取开发计划、AGENTS、README、架构/部署/发布/性能文档、workspace 配置、CI、Docker、Schema 与全部 migration；存在 `.codegraph/`，代码定位和调用关系审查优先使用 CodeGraph。

自动化测试本身无失败，但生产组合运行暴露出核心链路、分享、安全、依赖和证据完整性问题，不能发布。

## 2. Task Audit

- Total Tasks: **55**
- PASS: **36**
- NEEDS_REVIEW: **19**
- BLOCKED: **0**（这里的 BLOCKED 仅表示计划状态；发布阻断项见第 21 节）
- 计划文件中没有残留 TODO / IN_PROGRESS / BLOCKED；但 DONE 不能替代验收证据。

| TASK | 结论 | 依据或缺口 |
|---|---|---|
| TASK-001 初始化 pnpm Monorepo | PASS | workspace 安装、递归命令正常 |
| TASK-002 初始化 Taro 微信小程序 | PASS | Taro 4 production weapp build 成功 |
| TASK-003 初始化 Fastify 服务 | PASS | build、启动、优雅停止和 health 通过 |
| TASK-004 建立共享 Schema 与基础类型 | PASS | Schema 7/7 通过 |
| TASK-005 配置 PostgreSQL、Drizzle 与首个迁移 | PASS | 修复 journal 后，真实 PostgreSQL 空库 9 个迁移及幂等重跑通过 |
| TASK-006 创建 User 数据模型 | PASS | 真实 PostgreSQL user/preferences 集成测试通过 |
| TASK-007 实现微信登录与 JWT | PASS | 服务端认证、无效/过期 JWT 测试通过；正式微信账号仍需人工 smoke |
| TASK-008 实现小程序登录与会话 | PASS | 会话、并发登录去重、401 重登测试通过 |
| TASK-009 创建 Trip 核心数据模型 | PASS | Schema、CHECK/FK/索引已在真实库核验 |
| TASK-010 实现 Trip CRUD API | PASS | auth、创建、查询、分页、权限、软删除测试通过 |
| TASK-011 实现首页旅游需求表单 | PASS | 边界和 DTO 测试通过 |
| TASK-012 串联 Trip 草稿与详情骨架 | PASS | API/小程序服务测试通过 |
| TASK-013 定义 WeatherProvider 与天气 Schema | PASS | Provider 边界和共享 Schema 存在且有测试 |
| TASK-014 实现 QWeatherProvider | PASS | 200/401/403/404/429/5xx/timeout 映射测试通过 |
| TASK-015 实现天气缓存与气候参考 | PASS | 真实 DB cache/climate 测试、stale fallback 测试通过 |
| TASK-016 实现天气 API 与规则集成 | PASS | forecast/climate/unavailable 和天气规则测试通过 |
| TASK-017 定义 MapProvider 与 RouteProvider | PASS | 两个 Provider 边界保留，未引入 Redis |
| TASK-018 实现 AMapProvider 目的地与 POI | PASS | 响应解析、字段缺失、错误/配额测试通过 |
| TASK-019 实现 POI 持久化与缓存 | NEEDS_REVIEW | cache-aside 有测试；但攻略明细 `poi_id` 仅接受 UUID，真实高德 providerPoiId 会被 `parseUuidOrNull` 丢弃，持久化追溯不完整 |
| TASK-020 实现候选 POI 过滤与偏好评分 | PASS | 城市、去重、类别、偏好、天气评分测试通过 |
| TASK-021 实现餐饮与住宿区域候选 | NEEDS_REVIEW | `food-candidates.ts`、`accommodation-areas.ts` 及验收测试均为空文件 |
| TASK-022 实现 Haversine 与简单分组 | PASS | 数值误差、边界、确定性分组测试通过 |
| TASK-023 实现 AMapRouteProvider | NEEDS_REVIEW | Provider 单测充分，但生产 `server.ts` 未实例化/注入该 Provider |
| TASK-024 实现每日贪心排序与路线补全 | NEEDS_REVIEW | `day-route-planner.ts`、`route.service.ts` 和对应测试为空；workflow 只有部分直接拼接逻辑 |
| TASK-025 实现时间、营业与路线业务校验 | PASS | 重叠、顺序、营业时间、容量和 schedule adjust 测试通过 |
| TASK-026 定义 TripPlan JSON Schema | PASS | required/enum/additionalProperties 等测试通过 |
| TASK-027 定义 LLMProvider 并实现 OpenAICompatibleProvider | PASS | 实现与 429/retry/Structured Output 测试存在；生产接线问题归入 TASK-033 |
| TASK-028 实现自然语言约束解析 | PASS | 空输入不调用、解析、失败降级、注入隔离测试通过 |
| TASK-029 建立版本化 Prompt 与精简 Context | PASS | Prompt 版本、截断、上下文测试通过；`context-builder.test.ts` 本身为空，证据来自其他测试 |
| TASK-030 实现结构化 Trip 生成 | PASS | mock Provider 下生成、遥测和事实回填测试通过 |
| TASK-031 实现 AI 输出校验与一次修复 | PASS | 合法、一次修复、二次失败安全终止测试通过 |
| TASK-032 创建生成任务与状态 API | PASS | API、active job unique、claim/recovery 单测通过 |
| TASK-033 实现端到端 Trip Generation Workflow | NEEDS_REVIEW | workflow 单测通过，但生产进程未创建 LLM/Route Provider，也未启动 `GenerationWorker`；真实任务持续 queued |
| TASK-034 实现小程序生成进度页 | NEEDS_REVIEW | 页面/轮询实现存在；生产任务不会推进，无法完成实际成功/失败闭环 |
| TASK-035 事务化保存攻略与详情 API | NEEDS_REVIEW | 事务/回滚/幂等用 mock DB 验证；未完成真实生成落库，providerPoiId 追溯还有缺口 |
| TASK-036 实现攻略 Timeline 页面 | NEEDS_REVIEW | 组件存在，但 `day-timeline/index.scss` 与 `timeline.test.ts` 为空，历史 PASS 是空文件包装结果 |
| TASK-037 实现地点详情与微信导航 | PASS | 坐标顺序、非法坐标、平台失败测试通过；真机仍需人工验证 |
| TASK-038 展示天气、住宿、预算与提示 | NEEDS_REVIEW | 多个组件样式文件和 `details-card.test.ts` 为空，未形成可信验收覆盖 |
| TASK-039 完善 Loading/Empty/Error/重试状态 | PASS | 状态组件与错误映射测试存在；平台生命周期仍需人工验证 |
| TASK-040 实现“我的攻略”分页列表 | PASS | cursor pagination、合并去重和空状态逻辑有测试 |
| TASK-041 实现收藏与删除 | PASS | API 权限、幂等收藏、busy conflict、软删除测试通过 |
| TASK-042 实现微信分享攻略卡片 | NEEDS_REVIEW | 小程序调用 `/trips/:id/share`，服务端无对应路由/存储；生产 smoke 返回 404 |
| TASK-043 实现 API 限流与安全基线 | NEEDS_REVIEW | `rate-limit.ts`、`security.ts`、`security.test.ts` 为空；65 次认证请求全为 200，无 429；常见安全头缺失 |
| TASK-044 实现结构化日志、AI 日志与健康指标 | PASS | 脱敏、hash、requestId/traceId 单测和 health 通过；真实生成链路因 worker 缺失无法串联完整 ID |
| TASK-045 完善 Provider 超时、重试与降级 | PASS | retry-after、429、5xx、timeout、stale fallback 测试通过 |
| TASK-046 完成隐私、Secret 与数据授权检查 | PASS | 文档和客户端/仓库扫描无实质密钥；正式账号授权需人工确认 |
| TASK-047 建立 MVP API/Workflow 集成测试 | NEEDS_REVIEW | 多数 API 有测试，但 E2E 使用 mock query/provider；share 未覆盖真实 API，空测试文件会被 Node 计为通过 |
| TASK-048 做生成性能与成本基线 | NEEDS_REVIEW | 1/3/7/10 天用例通过，但延迟、Token、成本均为注入的合成值，不是 Provider 实测 |
| TASK-049 配置生产部署与 CI | NEEDS_REVIEW | Docker 已修到可构建且健康；CI 没有 lint、真实 PostgreSQL service、migration 或 Docker build，Compose 也没有迁移步骤 |
| TASK-050 微信开发者工具、真机与上线验收 | NEEDS_REVIEW | 当前环境无法复现历史微信工具/iOS/Android 声明，必须人工重验 |
| TASK-051 完善版本查询与版本写入服务 | PASS | immutable history、CAS、权限和 API 测试通过 |
| TASK-052 实现单日重新生成 | NEEDS_REVIEW | 隔离 workflow/API 测试通过；生产 LLM Provider 未接线，真实环境不可用 |
| TASK-053 实现替换行程项 | NEEDS_REVIEW | 白名单/CAS/route 重算隔离测试通过；生产 LLM/Route Provider 未接线 |
| TASK-054 实现自然语言调整与单日优化 | NEEDS_REVIEW | 意图与 CAS 隔离测试通过；生产 LLM Provider 未接线，真实 smoke 无法完成 |
| TASK-055 增加地图页与临近出发天气刷新 | NEEDS_REVIEW | weather refresh/API 和地图 service 测试存在；地图页与前后台/真机行为待微信工具及双端验证 |

## 3. Static Checks

| 检查 | 结果 | 证据 |
|---|---|---|
| `pnpm install --frozen-lockfile` | PASS | lockfile 不变、4 workspace 已是最新；仅 pnpm 自身版本元数据网络查询警告 |
| `pnpm run lint` | **NOT_CONFIGURED** | 命令退出 0，但三个 workspace 均没有 `lint` script，实际没有 lint 任何文件 |
| `pnpm run typecheck` | PASS | schemas/server/miniapp 全部 0 error |
| `pnpm run build` | PASS | schemas tsc、server tsc、Taro `--type weapp` production build 成功 |
| `git diff --check` | FAIL | 用户现有变更中存在多个 EOF 空行及 `DEVELOPMENT_PLAN.md` 尾随空格；本轮未做无关格式化 |

CI 的 job 名称含 “Lint”，但 workflow 实际不执行 lint。CI 也没有 PostgreSQL service，因此数据库测试在 CI 会跳过/失去真实覆盖；没有 migration 或 Docker build gate。

## 4. Automated Tests

最后一次回归使用真实 `DATABASE_URL`：

| 套件 | PASS | FAIL | SKIPPED | 说明 |
|---|---:|---:|---:|---|
| packages/schemas | 7 | 0 | 0 | Node test 实际子测试数 |
| apps/miniapp | 33 | 0 | 0 | Node 提示 package 未声明 module type；两个空测试文件被当作文件级 PASS，不能视作功能覆盖 |
| apps/server | 181 | 0 | 0 | 真实 PostgreSQL 环境；其中 6 个空测试文件被当作文件级 PASS |
| database live integration | 2 | 0 | 0 | users/preferences、weather_cache/climate_normals |
| AI workflow | 已包含 | 0 | 0 | stub/mock Provider；不等于生产接线 |
| performance | 1 文件（6 场景） | 0 | 0 | 合成 benchmark，不是正式 Provider 性能 |

空测试文件：`accommodation-areas.test.ts`、`context-builder.test.ts`、`day-route-planner.test.ts`、`llm.provider.test.ts`、`security.test.ts`、`trip.repository.test.ts`、`details-card.test.ts`、`timeline.test.ts`。因此“全部测试通过”只能描述执行结果，不能证明这些模块完成。

后端已有的有效覆盖包括日期/预算/pace/Haversine/POI 评分/分日/时间冲突/错误映射/Schema，Weather/POI cache、版本/CAS、生成 workflow，以及多数 Provider 的正常、字段缺失、429、5xx、认证、配额、timeout 路径。API 覆盖 auth/trips/generation/status/weather/POI/favorite/delete/V1.5；share 无真实路由覆盖。

## 5. Architecture Review

- PASS：Taro 4 + React + TypeScript、Fastify 模块化单体、PostgreSQL + Drizzle 保持一致；没有 Redis、微服务、Turborepo 或复杂聚类算法。
- PASS：WeatherProvider、MapProvider、RouteProvider、LLMProvider 接口边界总体清晰；Structured Output 由 TypeBox Schema 约束。
- PASS：Trip Version 使用不可变快照和 compare-and-set（CAS）；generation_jobs 使用 PostgreSQL，并包含 `FOR UPDATE SKIP LOCKED`。
- FAIL：生产 composition root 只注入 WeChat/Weather/Map；没有构造 OpenAICompatibleProvider、AMapRouteProvider 或 GenerationWorker。接口实现存在但应用无法组合运行。
- RISK：AI 原始输出先做业务校验，事实 hydration 后没有再次执行完整业务校验；事实覆盖可能改变路线/时间相关字段后绕过最终规则复核。
- RISK：`trip_items.poi_id` 是 UUID，而高德 providerPoiId 通常不是 UUID；`parseUuidOrNull` 会丢弃追溯 ID，和“Provider 事实可追踪”ADR 存在偏差。
- 计划没有记录上述生产接线偏差的 ADR/Changelog，应视为实现错误而非已批准架构变化。

## 6. Ponytail Review

按 Ponytail/YAGNI 和 over-engineering 口径，本项目直接依赖总体克制，核心 Provider 抽象有明确外部边界，没有发现值得为本次审查新增框架的理由。按优先级的可删/可合并项：

1. `apps/server/src/modules/weather/climate-import.md`：空且与 `docs/climate-import.md` 角色重复；删除空副本，以 docs 为单一来源。
2. `apps/server/src/modules/trips/trip-version.repository.ts` 与旧 Trip repository 中存在两套相近版本保存事务；在生产接线修复后应以 CAS repository 为单一实现并删除无调用旧路径，先确认全部调用方。
3. 多个空实现、空样式和空测试不是“未来扩展点”，只制造完成假象；要么实现当前验收要求，要么删除对应虚假测试并把 TASK 明确标为未完成。
4. 根 compose 与 `apps/server/docker-compose.yml`（若继续保留）属于潜在双配置源；选定一个部署入口，避免变量和 health URL 再次漂移。
5. 未发现 Manager/Factory/Builder/Registry/BaseRepository 等无需求抽象；不建议为最终整改新增这些层。

## 7. AI Safety / Hallucination Verification

自动化通过：

- Context 外 POI 被 unknown whitelist 校验拒绝；重复 POI、非法 dayIndex、时间重叠、非法枚举/字段被拒绝。
- Provider 的名称、地址、坐标、路线、天气会覆盖模型篡改值。
- malformed/非法结构触发一次 repair；第二次仍非法会 `AI_INVALID_OUTPUT`，不会保存半成品。
- additionalRequirements 使用标签隔离、截断和有限意图 Schema；注入样例不能绕过 whitelist/Schema。
- climate_reference 和 unavailable 有显式 data notice，不伪装 forecast。

不足：

- 全部 AI 安全测试使用 mock LLM/Provider，未使用正式模型做对抗 smoke。
- hydration 后缺少第二次完整业务校验。
- 餐饮/住宿确定性候选模块为空，住宿区域可能回退依赖模型文本；不能据此承诺“不虚构”。
- 生产 LLM/worker 根本未接线，无法验证真实 requestId → traceId → jobId → tripId 链路。

## 8. Database Verification

- Fresh database：在专用 PostgreSQL 16.15 空库执行 0000–0008。首次发现 journal 指向不存在的 `0002_plain_stingray.sql`；修为 `0002_trips` 后 9 个迁移全部成功。
- Migration idempotency：对最新版数据库再次执行 `pnpm db:migrate` 成功，无重复 DDL。
- Upgrade test：专用旧库先执行 0000–0005，插入测试用户，再执行 0006–0008；测试用户保留，最新版列可读取。
- Schema：真实库包含 12 个 public tables，迁移元数据位于 `drizzle.__drizzle_migrations`，共 9 条。
- 约束：实际 DDL 确认 Trip people/date/budget/status CHECK、FK、generation job progress/attempt/status CHECK、active job partial unique index。
- Job：代码使用 `FOR UPDATE SKIP LOCKED`；claim/recovery/concurrent active job 测试通过，但并发测试主要使用 mock query，不是多进程 PostgreSQL 压测。
- Trip Version：事务 rollback/idempotency/CAS/VERSION_CONFLICT 测试通过，但完整攻略真实生成落库未完成，不能证明生产数据闭环。
- Soft delete：API 测试通过。

## 9. API Verification

| API 范围 | 结论 |
|---|---|
| auth / trips / weather / POI / favorite / delete | 自动化 PASS；正式 Provider/微信账号 smoke 待人工 |
| generation / generation-status | 创建返回 202，status 返回 200；生产任务数分钟后仍为 `queued/queued/0`，FAIL |
| share | 生产 `POST /api/v1/trips/:id/share` 返回 404 `NOT_FOUND`，FAIL |
| regenerate day / replace item / adjust | 隔离 API 测试 PASS；生产缺 LLM/Route Provider，不能作为可用证明 |
| owner permission | 已覆盖跨用户读取、删除、收藏、生成及 V1.5 的 403/隔离路径 |
| pagination / conflicts | cursor、busy、active job、CAS conflict 有测试 |

受控 production smoke 使用本轮专用 UUID 用户和 Trip，不使用真实用户数据。登录未调用真实微信；测试 JWT 只存在临时进程/容器环境。

## 10. Frontend Verification

- `pnpm run typecheck`、33 个测试、Taro production weapp build 均通过。
- 表单覆盖 destination/date/preferences/pace/people/transport/budget/departure/additionalRequirements 及过去日期、日期逆序、>10 天、人数、预算、文本长度边界。
- 生成 service 覆盖 queued/running/failed；本轮修复无 body POST 被错误加 `content-type: application/json` 导致 Fastify 400 的问题。
- Profile/Trips service 覆盖分页、收藏、删除和错误映射。
- 未验证：微信页面真实渲染、后台/恢复/轮询清理、Safe Area、小屏、长文本、分享卡片、真实 `wx.login`、真实 `wx.openLocation`。
- Timeline/details 的两个测试为空，多个组件 SCSS 为空，不能宣称视觉和交互验收完成。

## 11. Security Verification

- `pnpm audit --prod --audit-level high`：**FAIL**，13 个漏洞（1 critical、1 high、9 moderate、2 low）。
  - critical：`swiper` prototype pollution，经 Taro components 引入；修复版本 `>=12.1.2`。
  - high：`drizzle-orm <0.45.2` 标识符转义 SQL injection；当前为 `0.44.7`。
- Rate limit：FAIL。对认证 weather 接口连续 65 次请求得到 65 个 200、0 个 429。
- Headers：FAIL。实际 health 响应没有 `X-Content-Type-Options`、`X-Frame-Options`、CSP、HSTS。
- Authentication/authorization：JWT 无 token/篡改/过期和 owner permission 测试通过。
- Schema/injection：TypeBox `additionalProperties: false`、参数化 SQL、Prompt fencing 有测试；高危 Drizzle 公告仍需升级评估。
- Secret scan：未发现实质 LLM/AMap/QWeather/JWT/DATABASE/微信 secret；最终镜像环境仅含 Node/NODE_ENV/PORT/HOST，没有固化运行时 key。
- Repo hygiene：存在跟踪的约 2.69 MB SWC 原生二进制和大量未提交文件；未发现 `.env`、dump 或日志被提交。

## 12. Performance Verification

- `pnpm run test:perf`：1 个 test file、6 个场景通过，0 fail/skip。
- 场景覆盖 1/3/7/10 天、一次 repair、repair 失败。
- 该 harness 使用 mock DB/Provider，并硬编码/注入阶段延迟和 token 值；约 200 ms 的测试运行时间不能证明文档中的 12.5–52 秒或 P95 ≤ 90 秒。
- `PERFORMANCE_BASELINE.md` 已加证据边界并把“实测达标”改为合成/待实测；未修改任何数值来掩盖回退。
- 正式 Provider total/weather/POI/route/AI/persistence latency、token、成本均为 **MANUAL_VERIFICATION_REQUIRED**。

## 13. Deployment Verification

- Docker build：PASS，production multi-stage 镜像 `62,466,594` bytes。
- Runtime：PASS，`USER node`，production dependencies 独立部署，镜像无运行时 Secret。
- Health：修复 `/api/v1/health/live|ready` 别名和 IPv6 localhost 探针后，容器状态 `healthy`，live/ready 均 HTTP 200。
- Graceful shutdown：`docker stop --timeout 10` 在约 0.15 秒内完成。
- Compose：修正 JWT/AMap 变量名并要求 Secret 显式注入后，`docker compose config --quiet` PASS。
- Database：PostgreSQL health 和 migration 手动 PASS；Compose 没有自动 migration service/entrypoint，发布 SOP 必须在启动 server 前显式迁移。
- Dockerfile 首次真实构建发现缺根 `tsconfig.base.json` 和 pnpm 11 deploy workspace 限制；均已最小修复。
- 部署仍被 production worker/provider 未接线、安全和依赖漏洞阻断。

## 14. WeChat Developer Tools

**MANUAL_VERIFICATION_REQUIRED**。当前环境没有可操作的已登录微信开发者工具，历史 `RELEASE_REPORT.md` 的通过声明无法复现，已标记为历史且不可作为发布证据。

## 15. iOS Verification

**MANUAL_VERIFICATION_REQUIRED**。当前 Agent 无法操作真实 iOS 微信设备，禁止标为 PASS。

## 16. Android Verification

**MANUAL_VERIFICATION_REQUIRED**。当前 Agent 无法操作真实 Android 微信设备，禁止标为 PASS。

## 17. MVP Release Checklist

| # | 检查项 | 结论 | 当前证据 |
|---:|---|---|---|
| 1 | 微信登录正常，过期会话可恢复 | MANUAL_VERIFICATION_REQUIRED | mock 自动化通过；正式微信账号未测 |
| 2 | 首页表单全部字段正常 | PASS | 表单/DTO 测试 |
| 3 | 日期与 10 天边界校验 | PASS | 前后端测试 |
| 4 | 城市、天气、来源提示 | MANUAL_VERIFICATION_REQUIRED | Provider mock/fixture 通过，正式账号与 UI 未测 |
| 5 | 真实 POI/餐饮、住宿区域 | FAIL | 餐饮/住宿模块为空，providerPoiId 持久化缺口 |
| 6 | 路线分日/少折返/耗时/降级 | FAIL | 生产 RouteProvider 未注入，planner 文件为空 |
| 7 | AI 多步骤/Structured Output/校验 | FAIL | 隔离测试通过，生产 LLM/worker 未接线 |
| 8 | 一次修复、失败可恢复 | FAIL | 生产链路不可运行 |
| 9 | 生成 Loading 与离开返回 | FAIL | 生产任务持续 queued |
| 10 | Timeline/地点/地图导航 | MANUAL_VERIFICATION_REQUIRED | service 测试通过，空 Timeline 测试、无真机 |
| 11 | 保存/列表/收藏/删除 | FAIL | CRUD 通过，但真实攻略无法生成保存 |
| 12 | 好友/群分享及权限 | FAIL | share API 404 |
| 13 | API Key 只在服务端 | PASS | repo/client/image 扫描 |
| 14 | login/generate/weather/poi Rate Limit | FAIL | 实测无 429，插件为空 |
| 15 | DTO 与响应 Schema | PASS | TypeBox 路由/Schema 测试 |
| 16 | Trip owner 权限 | PASS | API/V1.5 权限测试 |
| 17 | Prompt/未知 POI/SQL/XSS 风险 | FAIL | Prompt/POI 测试通过，但 Drizzle high 漏洞和安全插件缺失 |
| 18 | 日志脱敏及四类 ID 追踪 | FAIL | 单测通过，真实生成全链路不可运行 |
| 19 | Secret scan 和客户端产物 | PASS | 无实质密钥 |
| 20 | 隐私/第三方授权 | MANUAL_VERIFICATION_REQUIRED | 文档存在，正式合同/账号授权需负责人确认 |
| 21 | lint/typecheck/test/build | FAIL | type/test/build 通过；lint 未配置 |
| 22 | API 集成与生成闭环 | FAIL | mock 闭环通过，生产闭环失败 |
| 23 | Loading/Empty/Error/Retry | MANUAL_VERIFICATION_REQUIRED | 部分逻辑测试，微信 UI 未测 |
| 24 | 1/3/7/10 天性能成本基线 | FAIL | 只有合成值，无正式 Provider 数据 |
| 25 | 备份/迁移/回滚已演练 | MANUAL_VERIFICATION_REQUIRED | migration 实测；备份恢复/PITR 未实际演练 |
| 26 | 微信开发者工具无阻塞警告 | MANUAL_VERIFICATION_REQUIRED | 无当前工具证据 |
| 27 | iOS + Android 主链路 | MANUAL_VERIFICATION_REQUIRED | 无当前真机证据 |
| 28 | 微信类目/域名/权限/隐私 | MANUAL_VERIFICATION_REQUIRED | 需公众平台负责人核对 |
| 29 | production health 与 smoke | FAIL | health 通过；generate/share 闭环失败 |

## 18. Bugs Found

| Bug | Severity | Root Cause | Fix | Regression Test / Evidence |
|---|---|---|---|---|
| Drizzle fresh migration 无法启动 | P0 | journal tag 与实际 `0002_trips.sql` 文件名不一致 | journal 改为 `0002_trips` | 新增真实 `readMigrationFiles` 测试；fresh + idempotent + upgrade PASS |
| Docker build 缺根 tsconfig | P0 | builder 未复制 `tsconfig.base.json` | 加入 workspace manifest COPY | 实际 Docker build PASS |
| pnpm 11 production deploy 失败 | P0 | 新 deploy 实现要求 workspace 注入 | 对现有 workspace 使用 `deploy --legacy` | 实际 Docker build PASS |
| 文档/镜像 health URL 404 | P0 | 代码只注册 `/health/*`，部署要求 `/api/v1/health/*` | 保留旧路由并增加 API 前缀别名 | health tests + 容器 curl 200 |
| Docker HEALTHCHECK 始终 unhealthy | P0 | Alpine wget 将 localhost 解析为 `::1`，服务监听 IPv4 | 探针改用 `127.0.0.1` | 容器状态 `healthy`, failing streak 0 |
| 小程序 generate POST 返回 400 | P0 | API wrapper 对无 body 请求也强制 JSON content-type，Fastify 拒绝空 JSON | 仅在 `data !== undefined` 时添加 JSON 头 | 先失败后通过的 generation service 测试；生产无 header 返回 202 |
| Compose 变量不生效/默认 mock Secret | P0 | 变量名与 config 不一致且生产回退值不安全 | 修正 `*_SECONDS`/`AMAP_API_KEY`，Secret 改为必填 | `docker compose config --quiet` PASS |
| 生成任务永远 queued | P0 | production composition root 未启动 worker，也未注入 LLM/Route Provider | **未修复**；超出小范围 bugfix，需完成现有架构接线 | 实际 job 数分钟保持 queued |
| 分享接口 404 | P0 | Schema/客户端存在，但服务端 route/repository/schema 已缺失 | **未修复**；需恢复既定 TASK 实现及权限模型 | production POST 返回 404 |
| 无 Rate Limit/安全 headers | P0 | 插件文件为空且 app 未注册 | **未修复** | 65/65 为 200；headers 为空 |

## 19. Remaining Risks

- 正式 WeChat、AMap、QWeather、LLM 账号完全未做受控 smoke；配额、认证、字段漂移和大陆网络可用性未知。
- `retryable` 对 succeeded job 也返回 true，语义可疑，可能导致 UI 显示错误重试入口。
- readiness 只验证数据库连通性，不验证 migration 版本、worker、LLM/Route Provider；本轮即出现 ready=200 但核心生成不可用。
- CI 的测试总数会把空 `.test.ts` 编译文件计为 PASS，历史 100% 通过率具有误导性。
- 工作区有大量用户未提交变更和 untracked 发布文件，无法把当前验证结论绑定到一个可复现 commit。
- Git diff 存在格式问题；不会阻塞运行，但表明 release branch 尚未整理。
- 正式性能、成本、并发 worker、lease crash 多进程恢复和大数据量分页没有真实容量测试。

## 20. Manual Verification Required

完成 P0 代码修复和依赖升级后，按以下步骤重新验收：

1. 微信开发者工具：导入 `apps/miniapp/dist`，确认 appid、合法 request 域名和 HTTPS；清空缓存后编译，Console 0 error、Network 无 4xx/5xx。
2. 登录：首次 `wx.login`、JWT 过期恢复、取消授权/网络失败/服务 5xx；确认日志不出现 code/OpenID/token。
3. 创建 Trip：覆盖 1/3/7/10 天、边界输入和长文本；正式 AMap/QWeather/LLM 账号生成，记录四类 ID 和各阶段延迟/token/cost。
4. 生成页：queued → running → succeeded、失败重试、切后台 30 秒、恢复、离页再进、轮询清理。
5. 详情：Timeline、天气来源、路线降级、POI 地址/坐标、住宿区域、预算/提示、小屏/长文本。
6. 分享：本人创建/撤销 token；好友和群内未登录/已登录打开；非 owner 不可编辑/删除；分享撤销后立即失效。
7. 地图：真实 `wx.openLocation` 的经纬度、名称、地址；拒绝/失败提示。
8. Profile：分页、收藏、删除、空/错误/重试；生成中删除冲突。
9. iOS：至少一台当前支持版本，走启动→登录→创建→生成→详情→地图→收藏→好友/群分享→前后台→返回任务→删除；检查 Safe Area、键盘和长列表。
10. Android：同一主链路，额外检查返回键、软键盘、不同厂商地图选择和后台回收恢复。
11. 微信公众平台：类目、主体资质、隐私指引、request 合法域名、体验版/审核版、API 权限和第三方数据授权由负责人签字。
12. 运维：正式候选镜像先 migrate，再滚动启动；演练 pg_dump/pg_restore、旧镜像回滚、数据库断连 readiness、SIGTERM、告警和日志检索。

## 21. Release Blocking Issues

1. **P0：生产生成链路不可用。** `server.ts` 未构造 LLM/Route Provider，未启动 GenerationWorker；任务永久 queued，Trip 无法生成/保存。
2. **P0：分享功能不可用。** 客户端/Schema 与服务端不一致，share API 返回 404。
3. **P0：安全基线未实现。** Rate Limit 插件为空且无 429，安全 headers 缺失。
4. **P0：生产依赖存在 critical/high 公告。** swiper critical、drizzle-orm high；必须升级、回归并评估兼容性。
5. **P1：多个计划内实现/测试为空。** 餐饮、住宿、每日路线、安全和关键 UI 没有可信实现/验收证据。
6. **P1：CI 不能作为 release gate。** lint 未配置，CI 不跑真实 PostgreSQL/migration/Docker，空测试会产生误导 PASS。
7. **P1：性能与设备证据不可用。** 性能数据为合成值；微信开发者工具、iOS、Android 和正式 Provider 均需重验。

## 22. Final Decision

### NOT_READY_FOR_RELEASE

虽然最终代码状态的 typecheck、自动化测试、weapp/server build、真实 PostgreSQL migration 和 Docker health 均通过，但生产核心生成与分享不可用，安全基线缺失，并存在 critical/high 依赖漏洞。必须先解决第 21 节 P0，再重新执行完整自动化、正式 Provider smoke、微信开发者工具和 iOS/Android 双真机验收。
