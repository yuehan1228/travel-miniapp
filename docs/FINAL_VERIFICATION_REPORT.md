# Final Verification Report

## 1. Verification Summary

| 项目 | 值 |
|---|---|
| Git Commit（审查基线） | `fc61358c3aa838a41e33fc10b2156ecfc8a59157` |
| Branch | `main` |
| 工作区 | 包含本报告第 18 节列出的必要修复；未创建 commit |
| Node.js | `v24.18.0`（生产镜像基础层 `24.20.0`） |
| pnpm | `11.17.0` |
| PostgreSQL | `16.15`，镜像 `postgres:16-alpine` |
| 验证日期 | `2026-09-02`（Asia/Shanghai） |
| 自动化结论 | 静态检查、构建、253 个测试、真实 PG 集成、迁移升级、性能夹具、Docker 运行时均通过 |
| 最终结论 | **WAITING_FOR_MANUAL_VERIFICATION** |

本结论只基于当前代码和本轮实际命令结果。没有把 TASK 的 `DONE`、历史发布报告、Mock Provider、微信开发者工具或真机的历史文字声明当作当前证据。当前环境没有正式微信/高德/和风/LLM 凭据，也不能操作微信开发者工具、iOS 或 Android 设备。

## 2. Task Audit

- Total Tasks: **55**
- PASS: **42**
- NEEDS_REVIEW: **13**
- BLOCKED: **0**

`NEEDS_REVIEW` 表示实现和自动化证据存在，但任务验收包含当前环境无法复现的 GUI、真机、微信平台或商业授权步骤；它不等于代码测试失败。

| TASK | 状态 | 当前证据 / 未闭环点 |
|---|---|---|
| TASK-001 初始化 pnpm Monorepo | PASS | 4-project workspace，冻结安装、递归脚本通过 |
| TASK-002 初始化 Taro 微信小程序 | NEEDS_REVIEW | weapp production build 通过；未在微信开发者工具加载 |
| TASK-003 初始化 Fastify 服务 | PASS | build、生产容器、live/ready、SIGTERM exit 0 |
| TASK-004 建立共享 Schema 与基础类型 | PASS | schemas 7/7 |
| TASK-005 配置 PostgreSQL、Drizzle 与首个迁移 | PASS | PG16 空库 0000–0009、重复迁移、升级迁移均通过 |
| TASK-006 创建 User 数据模型 | PASS | 真实 PG user/preferences 集成测试 |
| TASK-007 实现微信登录与 JWT | PASS | Provider 错误映射、JWT 正常/篡改/过期、API 鉴权测试 |
| TASK-008 实现小程序登录与会话 | NEEDS_REVIEW | 会话、并发去重、401 恢复通过；真实 `wx.login` 未执行 |
| TASK-009 创建 Trip 核心数据模型 | PASS | PG CHECK/unique/FK、CRUD 与事务验证 |
| TASK-010 实现 Trip CRUD API | PASS | 真实 PG 闭环及 API 权限/分页/软删除 |
| TASK-011 实现首页旅游需求表单 | NEEDS_REVIEW | 校验与 DTO 测试通过；微信端交互未人工验证 |
| TASK-012 串联 Trip 草稿与详情骨架 | PASS | API 与真实 PG E2E |
| TASK-013 定义 WeatherProvider 与天气 Schema | PASS | 边界和 Schema 测试 |
| TASK-014 实现 QWeatherProvider | PASS | 正常、空/字段异常、401/403/404/429/5xx/timeout |
| TASK-015 实现天气缓存与气候参考 | PASS | 真实 PG cache/climate 测试 |
| TASK-016 实现天气 API 与规则集成 | PASS | forecast/climate/unavailable 与极端天气规则 |
| TASK-017 定义 MapProvider 与 RouteProvider | PASS | 允许的 Provider 边界保持 |
| TASK-018 实现 AMapProvider 目的地与 POI | PASS | 解析、缺字段、鉴权/配额/重试测试 |
| TASK-019 实现 POI 持久化与缓存 | PASS | cache-aside、去重、`providerPoiId` 追踪 |
| TASK-020 实现候选 POI 过滤与偏好评分 | PASS | 城市/类别/重复/偏好/天气确定性测试 |
| TASK-021 实现餐饮与住宿区域候选 | PASS | 餐饮白名单、住宿仅区域、无虚假价格 |
| TASK-022 实现 Haversine 与简单分组 | PASS | 距离误差、边界、确定性分组 |
| TASK-023 实现 AMapRouteProvider | PASS | 四种交通模式及错误/降级测试 |
| TASK-024 实现每日贪心排序与路线补全 | PASS | 相邻边、少折返、单段降级 |
| TASK-025 实现时间、营业与路线业务校验 | PASS | 重叠、容量、营业冲突、路线规则 |
| TASK-026 定义 TripPlan JSON Schema | PASS | TypeBox 完整/非法结构测试 |
| TASK-027 定义 LLMProvider 并实现 OpenAICompatibleProvider | PASS | 两种 Structured Output、fallback、超时/429/鉴权/损坏响应 |
| TASK-028 实现自然语言约束解析 | PASS | 空输入零调用、硬约束优先、Prompt 隔离 |
| TASK-029 建立版本化 Prompt 与精简 Context | PASS | 白名单上下文及版本契约测试 |
| TASK-030 实现结构化 Trip 生成 | PASS | 结构化生成、遥测、事实回填 |
| TASK-031 实现 AI 输出校验与一次修复 | PASS | 首次非法 repair 一次、再次非法安全失败且不落半成品 |
| TASK-032 创建生成任务与状态 API | PASS | 真实 PG active unique、SKIP LOCKED、状态/重试 |
| TASK-033 实现端到端 Trip Generation Workflow | PASS | 真实 PG + Stub Provider 主闭环与 Worker |
| TASK-034 实现小程序生成进度页 | NEEDS_REVIEW | 状态映射/轮询测试通过；前后台生命周期待工具/真机 |
| TASK-035 事务化保存攻略与详情 API | PASS | 回滚、幂等、版本与详情快照 |
| TASK-036 实现攻略 Timeline 页面 | NEEDS_REVIEW | 格式化/组件 build 通过；长列表视觉与帧率未测 |
| TASK-037 实现地点详情与微信导航 | NEEDS_REVIEW | 经纬度与平台调用单测通过；真机 `wx.openLocation` 未测 |
| TASK-038 展示天气、住宿、预算与提示 | NEEDS_REVIEW | 卡片映射通过；多尺寸视觉未测 |
| TASK-039 完善 Loading/Empty/Error/重试状态 | NEEDS_REVIEW | 状态和错误映射通过；弱网/断网交互未测 |
| TASK-040 实现“我的攻略”分页列表 | NEEDS_REVIEW | API 游标/合并测试通过；上拉交互未测 |
| TASK-041 实现收藏与删除 | PASS | API、权限、幂等、软删除测试 |
| TASK-042 实现微信分享攻略卡片 | NEEDS_REVIEW | token 生命周期和访客权限通过；微信好友/群打开未测 |
| TASK-043 实现 API 限流与安全基线 | PASS | 真实路由桶、429、请求体 64 KiB、安全头、配置校验 |
| TASK-044 实现结构化日志、AI 日志与健康指标 | PASS | trace 链、AI 日志、容器日志 canary 脱敏、探针 |
| TASK-045 完善 Provider 超时、重试与降级 | PASS | Retry-After、有限重试、stale fallback |
| TASK-046 完成隐私、Secret 与数据授权检查 | NEEDS_REVIEW | 代码/产物/镜像扫描通过；商业授权与微信后台待人工 |
| TASK-047 建立 MVP API/Workflow 集成测试 | PASS | 253 tests，0 skipped；新增真实 PG E2E |
| TASK-048 做生成性能与成本基线 | PASS | 六种确定性合成场景通过；报告已明确非真实 Provider SLA |
| TASK-049 配置生产部署与 CI | PASS | CI 配置核对、本地等价门禁、镜像/Compose/迁移/健康实测 |
| TASK-050 微信开发者工具、真机与上线验收 | NEEDS_REVIEW | 历史声明不可复现；本轮禁止伪造 PASS |
| TASK-051 完善版本查询与版本写入服务 | PASS | 历史不可变、真实 PG 并发 CAS 返回 `VERSION_CONFLICT` |
| TASK-052 实现单日重新生成 | PASS | 非目标日 hash 不变、权限/CAS/API |
| TASK-053 实现替换行程项 | PASS | 白名单、路线重算、营业冲突、版本 +1 |
| TASK-054 实现自然语言调整与单日优化 | PASS | 四类意图、unsupported、权限/Schema/CAS |
| TASK-055 增加地图页与临近出发天气刷新 | NEEDS_REVIEW | 刷新版本与地图服务测试通过；真机地图组件未测 |

## 3. Static Checks

| 检查 | 最终结果 | 说明 |
|---|---|---|
| `pnpm install --frozen-lockfile` | PASS | 4 workspace，锁文件一致 |
| `pnpm run lint` | PASS | 自定义仓库卫生检查；检查 JSON、空文件、危险 `eval`/疑似密钥，不等价于 ESLint 语义规则 |
| `pnpm run typecheck` | PASS | schemas/server/miniapp，0 error |
| `pnpm run build` | PASS | schemas/server TypeScript + Taro weapp production build |
| `git diff --check` | PASS | 无空白错误 |
| 空文件/TODO/FIXME | PASS | 业务源码无空文件、发布阻塞 TODO/FIXME；`.codegraph` WAL 不属于源码 |

## 4. Automated Tests

最终回归使用 `DATABASE_URL=postgres://travel:***@127.0.0.1:5432/travel pnpm run test`。

| Suite | PASS | FAIL | SKIPPED | 真实性边界 |
|---|---:|---:|---:|---|
| `packages/schemas` | 7 | 0 | 0 | 真实 TypeBox 运行时校验 |
| `apps/miniapp` | 36 | 0 | 0 | Node/Taro 平台桩；非微信 GUI/真机 |
| `apps/server` | 210 | 0 | 0 | 单元、Provider、API、Workflow、性能及真实 PG 条件测试 |
| 合计 | **253** | **0** | **0** | 外部付费 Provider 使用受控 Stub/HTTP fixture，不冒充真实供应商 |

真实 PG 条件用例包括 user/preferences、weather/climate、generation job 并发、Trip Version CAS 以及完整 API→Worker→持久化 E2E。本轮设置了 `DATABASE_URL`，没有数据库用例被 skip。

## 5. Architecture Review

| 决策 | 结果 |
|---|---|
| Taro 4 + React + TypeScript | 一致，Taro 4.2.1 / React 18.3.1 |
| Fastify 模块化单体 | 一致；路由、Service、Repository、Provider、Worker 边界保留 |
| PostgreSQL 核心基础设施 | 一致；事实缓存、任务、版本、审计均落 PG |
| Redis | 未引入；锁文件中的可选/传递包没有源码调用 |
| Map/Route/Weather/LLM Provider | 一致；未新增无价值 Provider 抽象 |
| Structured Output + Schema | 一致；TypeBox + 业务校验 + 一次 repair |
| Provider 事实覆盖 LLM | 一致；地址、坐标、天气、路线由白名单/回填控制 |
| `generation_jobs` DB 队列 | 一致；active unique、lease、SKIP LOCKED、attempts |
| Trip Version 不可变 | 一致；CAS 先抢占版本，事务内写快照 |

低风险偏差：计划曾描述 `trip_items.poi_id → pois.id ON DELETE SET NULL`，当前 schema 仅保留可选 UUID、快照和 `provider_poi_id`，没有 FK。当前业务需要快照在 POI 缓存清理后仍可读，因此未在发布审查中擅自新增迁移；该取舍尚缺正式 ADR/Changelog 解释。

## 6. Ponytail Review

已按 YAGNI、过度抽象、重复实现、依赖和死代码执行 `ponytail-review`。

已处理：删除 35 行、无调用方且与 `drizzle-kit migrate` 重复的 `src/db/migrate.ts`；删除生产源码未使用 import/变量；发布测试不再把 `iPhone` 或 `29/29` 字符串当作真机证据；把未生效的 root override 移到 pnpm 11 实际读取的 workspace 配置。

保留：`WorkerLifecycleManager` 集中处理轮询、stale recovery、健康状态和优雅停止，不是无意义 wrapper；四个 Provider 是计划明确允许且有多实现/桩测试价值的边界；两份相同 `.env.example` 分别服务根 Compose 和 server 本地启动，README 已澄清。

非阻塞简化建议：

1. `test/e2e/trip-flow.test.ts` 的大型手写 Drizzle 假库与多处重复 query-builder mock 成本高；真实 PG E2E 已补齐，后续可在覆盖等价后删除重复桩。
2. miniapp 测试缺少 `type: module`，Node 输出 `MODULE_TYPELESS_PACKAGE_JSON` 警告；不影响结果但增加噪声。
3. `scripts/lint.mjs` 是卫生扫描，不是完整 linter；本轮不为此重构工具链。

## 7. AI Safety / Hallucination Verification

- 未知/重复/跨城/黑名单 POI 被拒绝；模型篡改 address/location/weather/route 时由 Provider 上下文和事实回填覆盖。
- route 降级严格输出 `estimated_distance_only` 与 `durationMinutes=null`。
- Prompt injection 被边界标签和长度限制隔离，不能越过白名单、Schema 或业务校验，也不泄露 system prompt。
- 第一次非法输出触发一次 repair；第二次非法安全失败，事务不保存半成品。
- 覆盖 malformed/missing/unknown field、invalid enum/day/time/weather reference、unknown/duplicate POI 和时间重叠。

## 8. Database Verification

| 项目 | 结果 |
|---|---|
| Fresh DB | 0000–0009 在空 PG16 顺序执行成功，幂等重跑成功 |
| Upgrade | `travel_upgrade` 应用 0000–0008、写入 user/trip、应用 0009 两次；旧数据 `成都|NULL` 可读 |
| Schema additions | `share_token`、`provider_poi_id` 与相关索引存在 |
| CHECK | `people_count=0` 被 `trips_people_count_check` 拒绝 |
| Transaction rollback | 事务插入后 ROLLBACK，计数为 0 |
| Job concurrency | 两 worker 领取不同 job；active unique、stale 重领、max attempts 生效 |
| Trip CAS | 相同 base version 并发，仅一成功，另一个 409 `VERSION_CONFLICT` |
| E2E | login→draft→queue→worker→detail→favorite→share→soft delete 使用真实 PG |

E2E 的微信、地图、天气、路线、LLM 采用明确固定桩，只证明应用/SQL/事务/Worker 组合，不证明外部 Provider 可用。

## 9. API Verification

覆盖 auth、trips、generation、generation-status、weather、POI、favorite、delete、share、versions、regenerate-day、replace-item、adjust、refresh-weather。验证 TypeBox request/response Schema、HTTP status、稳定错误码、认证、owner 权限、游标分页、active job/版本冲突和软删除。跨用户私有 Trip 操作被拒绝；分享 token 仅提供访客只读访问并隐藏 owner-only 补充要求。

## 10. Frontend Verification

- miniapp typecheck、36 tests、Taro weapp production build 通过。
- 构建产物约 **848 KiB**、45 文件、最大 `vendors.js` 约 236 KiB，无 `.map`。
- 表单主要字段/边界、Generation 状态、详情格式、列表合并、收藏/删除、地图坐标和错误映射有自动化证据。
- 客户端 E2E 覆盖 login→create→generate→poll→detail→favorite→delete。
- 微信真实渲染、前后台、弱网、Safe Area、字体放大、帧率和原生能力仍属人工项。

## 11. Security Verification

- 64 KiB body limit 与稳定 `PAYLOAD_TOO_LARGE`；login/create/generate/weather/POI/global 专用桶、429、`Retry-After` 通过真实 Fastify route integration。
- 不再信任任意伪造 `X-Forwarded-For`，当前按 `request.ip` 限流。
- malformed JSON、unexpected properties、JWT 无效/过期、越权、参数化 SQL 和 Prompt injection 有测试。
- 当前源码、tracked files、miniapp dist、镜像扫描未发现真实 API key、JWT secret、DATABASE_URL、微信 secret 或私钥。
- 容器 canary `shareToken=final-log-canary-93f7` 的实际日志为 `shareToken=[REDACTED]`。
- `pnpm audit --prod --audit-level=high`：**0 critical / 0 high**。修复前的 Swiper critical 已消除；仍有 **9 moderate / 2 low**，来自 Taro 的 Webpack/esbuild/dev-server/uuid 构建或开发链。

## 12. Performance Verification

`pnpm --filter @travel-miniapp/server run test:perf` 通过；全量测试中 1/3/7/10 天、repair 成功、repair 耗尽六场景均通过。与 `docs/PERFORMANCE_BASELINE.md` 夹具一致，未修改基线掩盖回退。

| 场景 | 合成总耗时 | Input / Output tokens | 结论 |
|---|---:|---:|---|
| 1 天 | ~12.5s | 4,800 / 2,050 | 合成 PASS |
| 3 天 | ~22.0s | 9,050 / 3,930 | 合成 PASS |
| 7 天 | ~38.5s | 16,250 / 7,330 | 合成 PASS |
| 10 天 | ~52.0s | 21,650 / 9,880 | 合成 PASS |

这些是注入的确定性容量模型，不是正式 Provider P50/P95 或账单；正式 latency、tokens 和费用必须重新采样。

## 13. Deployment Verification

- Docker 多阶段生产镜像成功，**62,500,601 bytes**，默认 `uid=1000(node)`。
- 镜像仅含 production runtime、dist、migrations；未发现 `.env`、source map 或密钥标记。
- Compose 缺必填 Secret 时 fail-fast；一次性占位值 `docker compose config --quiet` 通过。
- 实测 Compose PG healthy → migration → Docker-built server → live 200 → ready 200。
- 容器 `healthy`；SIGTERM 后 `exit=0`、`OOMKilled=false`。
- Compose 不自动迁移，发布 SOP 明确要求“备份→迁移→启动”。

## 14. WeChat Developer Tools

**MANUAL_VERIFICATION_REQUIRED**。当前没有微信开发者工具 GUI；weapp build 成功不等于 Console/Network 无警告。历史报告的工具结果已标记为非当前证据。

## 15. iOS Verification

**MANUAL_VERIFICATION_REQUIRED**。未操作真实 iPhone，禁止标记 PASS。需验证登录、键盘、Safe Area、长 Timeline、前后台恢复、地图、好友/群分享和删除。

## 16. Android Verification

**MANUAL_VERIFICATION_REQUIRED**。未操作真实 Android，禁止标记 PASS。需验证系统返回键、键盘、长列表、字体/暗色模式、前后台恢复、地图、分享和删除。

## 17. MVP Release Checklist

计划中的 `[x]` 只表示开发阶段记录；下列是本轮重新判定。

| # | 检查项 | 当前状态 | 证据/缺口 |
|---:|---|---|---|
| 1 | 微信登录、过期恢复 | MANUAL_VERIFICATION_REQUIRED | 自动会话通过；真实 `wx.login` 未测 |
| 2 | 首页完整表单 | MANUAL_VERIFICATION_REQUIRED | 逻辑通过；微信 UI 未测 |
| 3 | 日期/天数边界 | PASS | schema/server/miniapp tests |
| 4 | 城市/天气/来源 | MANUAL_VERIFICATION_REQUIRED | 受控测试通过；正式 Provider/UI 未测 |
| 5 | 真实 POI/餐饮、住宿区域 | MANUAL_VERIFICATION_REQUIRED | 白名单通过；正式高德/授权未测 |
| 6 | 分日/少折返/路线降级 | MANUAL_VERIFICATION_REQUIRED | 算法通过；正式 RouteProvider 未测 |
| 7 | AI 多步骤/Structured Output | MANUAL_VERIFICATION_REQUIRED | fixture 通过；正式模型未测 |
| 8 | 非法输出 repair 一次 | PASS | 成功与二次失败测试 |
| 9 | Loading 与离开返回 | MANUAL_VERIFICATION_REQUIRED | 状态通过；生命周期未测 |
| 10 | Timeline/详情/导航 | MANUAL_VERIFICATION_REQUIRED | build/逻辑通过；原生导航未测 |
| 11 | 保存/列表/收藏/删除 | PASS | 真实 PG E2E |
| 12 | 微信好友/群分享 | MANUAL_VERIFICATION_REQUIRED | token 权限通过；微信卡片未测 |
| 13 | Key 仅服务端 | PASS | 源码/dist/镜像扫描 |
| 14 | 关键 API 限流 | PASS | route integration 429 |
| 15 | DTO/响应 Schema | PASS | routes/schema tests |
| 16 | Owner 权限 | PASS | 跨用户 API tests |
| 17 | Prompt/POI/SQL/XSS 风险 | PASS | 对抗/边界测试 |
| 18 | 日志脱敏/链路 ID | PASS | 单测 + 容器 canary |
| 19 | Secret/client dist scan | PASS | 自动测试 + 镜像扫描 |
| 20 | 隐私/数据来源/授权 | MANUAL_VERIFICATION_REQUIRED | 文档存在；协议/后台未核验 |
| 21 | lint/typecheck/test/build | PASS | 最终命令 |
| 22 | API/生成闭环 | PASS | 真实 PG + 外部桩 E2E |
| 23 | Loading/Empty/Error/Retry | MANUAL_VERIFICATION_REQUIRED | 逻辑通过；弱网视觉未测 |
| 24 | 1/3/7/10 性能成本基线 | PASS | 合成基准，边界明确 |
| 25 | 备份/迁移/回滚演练 | MANUAL_VERIFICATION_REQUIRED | 迁移/事务回滚通过；备份恢复未演练 |
| 26 | 开发者工具无阻塞警告 | MANUAL_VERIFICATION_REQUIRED | 无工具环境 |
| 27 | 两类真机主链路 | MANUAL_VERIFICATION_REQUIRED | 无物理设备 |
| 28 | 微信审核/域名/权限/隐私 | MANUAL_VERIFICATION_REQUIRED | 需正式主体后台 |
| 29 | production health/smoke | MANUAL_VERIFICATION_REQUIRED | 容器 health 通过；正式账号 smoke 未执行 |

统计：**13 PASS / 16 MANUAL_VERIFICATION_REQUIRED / 0 FAIL / 0 N/A**。

## 18. Bugs Found

| Bug | Severity | Root Cause | Fix | Regression Evidence |
|---|---|---|---|---|
| 登录限流未匹配真实路由 | P1 | 匹配 `/auth/login`，真实为 `/auth/wechat/login`；旧测试请求不存在路由 | 精确匹配真实路径并改测试 | 第 4 次 login 返回 429 |
| 限流可被伪造 XFF 绕过 | P1 | 无 trust-proxy 边界却读取 header | 使用 `request.ip`；文档限制代理边界 | 更换 XFF 仍共享桶 |
| 64 KiB body limit 未实现 | P1 | 使用默认值且无 413 映射 | 设置 64 KiB 与 `PAYLOAD_TOO_LARGE` | 65 KiB 返回 413 |
| 非法限流配置静默失效 | P1 | 直接 `Number()` 未校验 | 统一正整数解析 | malformed/0 启动失败测试 |
| share token 泄露请求日志 | P1 | 脱敏 key/URL 处理缺失 | key、查询串掩码、req serializer | 单测 + 容器 canary |
| 并发 Trip Version 返回原始 23505 | P1 | 先 insert version，后 CAS | 事务先 CAS，失败稳定 409 | 真实 PG 并发仅一成功 |
| Swiper critical 未真正 override | P0 | override 位置不被 pnpm 11 读取 | 移至 workspace，锁定 12.1.2 | audit 0 high/critical + build |
| “E2E” 只用假 DB | P1 test gap | 旧闭环没有真实 PostgreSQL | 新增真实 PG E2E | 1/1、全量 0 skipped |
| 发布测试把文档文字当真机证据 | P1 evidence | 断言 `iPhone`/`29/29` 字符串 | 改为历史报告非权威/结构检查 | release verification test |
| 部署/README 与代码不一致 | P2 | 限流描述过时、错误函数名、不存在 server dev script | 更新真实边界与命令 | 文档/Compose/最终审查 |
| 重复无调用迁移入口 | P2 | `db:migrate` 实际由 drizzle-kit 执行 | 删除 `src/db/migrate.ts` | typecheck/build/test |

## 19. Remaining Risks

1. 正式微信、高德、和风、LLM 的鉴权、配额、响应漂移、延迟、质量与成本未实测。
2. `LLM_MODEL=deepseek-v4-flash` 必须用目标供应商账号确认模型 ID 可用。
3. 进程内限流只适合单应用实例；多副本须使用可信网关或共享存储。
4. 依赖仍有 9 moderate / 2 low（Taro 开发/构建链）；禁止 dev server 暴露公网并跟随 Taro 升级。
5. `trip_items.poi_id` FK 计划偏差未写 ADR，需架构负责人确认。
6. lint 是有限卫生扫描；测试桩仍有未使用参数噪声。
7. 生产备份恢复、监控告警、日志保留和灾备时长未演练。
8. 微信 UI、双真机、正式域名、审核类目、隐私和商业授权待人工。

## 20. Manual Verification Required

按顺序执行并保存截图、requestId、traceId、jobId、tripId、设备/版本和时间戳：

1. 核对正式微信/高德/和风/LLM 凭据、endpoint/model、合同、署名、配额与域名白名单；Secret 不写仓库/工单正文。
2. staging 数据库先 `pg_dump`，执行升级迁移、验证旧 Trip，再完成一次备份恢复演练。
3. 部署本报告镜像，用专用账号完成 health→login→create→generate→status→detail→favorite→share→delete，并核对链路日志。
4. 微信开发者工具导入 `apps/miniapp/dist`，检查编译、Console、Network、所有页面、前后台、Loading/Empty/Error/Retry 和长文本。
5. iOS 至少一台完成全链，重点检查 Safe Area、键盘、Timeline、地图、好友/群分享和后台返回任务。
6. Android 至少一台完成全链，增加返回键、字体放大、暗色模式、键盘和长列表。
7. 微信后台核对 request 域名、类目、隐私指引、数据用途、审核说明与体验账号；体验版回归后提审。
8. 正式 Provider 分别运行 1/3/7/10 天和 repair，记录阶段 latency、tokens、费用与失败率，不覆盖合成基线。

## 21. Release Blocking Issues

没有未修复的自动化 P0、失败测试或迁移阻断项。但生产发布前下列人工门禁是真正阻断条件：

- 微信开发者工具体验版全链无阻塞问题。
- iOS 与 Android 各至少一台真机全链通过。
- 正式微信/高德/和风/LLM 账号和 `deepseek-v4-flash` 可用性确认。
- 微信后台域名、类目、隐私与第三方商业授权确认。
- staging 备份恢复和正式 Provider smoke 通过。

任一项失败，应将结论改为 `NOT_READY_FOR_RELEASE` 并修复后重新回归。

## 22. Final Decision

### **WAITING_FOR_MANUAL_VERIFICATION**

当前代码、真实 PostgreSQL 集成、迁移、自动化安全门禁、构建与生产容器达到进入人工发布验收的条件；由于微信开发者工具、iOS、Android、正式 Provider/模型账号、微信后台和备份恢复尚未由本轮实际验证，不能判定 `READY_FOR_RELEASE`。
