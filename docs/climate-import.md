# 气候常年值数据导入规范 (Climate Normals Import Guide)

本文档定义 `climate_normals` 表的数据导入规范、字段说明和数据合规要求。

## 1. 设计原则

1. **真实与可追溯**：绝不允许使用 AI 随意虚构历史温度、降水等气象事实。所有录入的气候常年值必须有明确的数据源名称、官方来源 URL、统计参考周期（如 1991-2020）和版本号。
2. **合规授权**：仅导入具有公开授权或许可的气象统计数据（例如中国气象局、国家气象科学数据中心发布的月度常年值公报）。
3. **允许空表**：在尚未获取特定城市合法气候授权数据前，保持该城市在 `climate_normals` 中为空；系统在超出预报期时将自动优雅降级为 `weatherType: unavailable`，绝不插入虚构数据。

## 2. 表结构定义

表名：`climate_normals`

| 字段名 | 类型 | 必填 | 说明 | 示例 |
|---|---|---|---|---|
| `id` | UUID | 是 | 主键，默认 `gen_random_uuid()` | `a1b2c3d4-...` |
| `location_key` | VARCHAR(64) | 是 | 地点标识，经纬度格式 `${lon},${lat}` 或城市 adcode | `104.06,30.65` 或 `510100` |
| `month` | SMALLINT | 是 | 月份 (1~12)，受 CHECK 约束 | `9` |
| `payload` | JSONB | 是 | 气候指标结构（包含气温、降雨等） | 见下文 Payload 结构 |
| `source_name` | TEXT | 是 | 数据来源机构/公报名称 | `国家气象科学数据中心` |
| `source_url` | TEXT | 是 | 数据来源页面或文档 URL | `http://data.cma.cn/normals/...` |
| `reference_period` | TEXT | 是 | 统计参考周期 | `1991-2020` |
| `version` | TEXT | 是 | 数据集版本 | `v1.0` |
| `imported_at` | TIMESTAMPTZ | 是 | 导入时间，默认当前时间 | `2026-08-31T00:00:00Z` |

唯一索引：`(location_key, month, version)`

## 3. Payload 结构规范

JSON 格式如下：

```json
{
  "condition": "常年温和多雨",
  "tempMinC": 18,
  "tempMaxC": 26,
  "precipitationMm": 85,
  "windScale": "1-2级",
  "airQuality": "良",
  "typicalCharacteristics": [
    "早晚温差较小",
    "秋季多阴雨天气"
  ]
}
```

字段说明：
- `condition`: 概括性常年气候描述（例如 "秋高气爽"、"高温多雨"）。
- `tempMinC`: 该月份月平均最低气温 (°C)。
- `tempMaxC`: 该月份月平均最高气温 (°C)。
- `precipitationMm`: 该月份月平均累计降水量 (mm)。
- `windScale`: 常年平均风力等级。
- `airQuality`: 常年平均空气质量评级。
- `typicalCharacteristics`: 常见气候特征提示（用于行程规则参考与提示）。

## 4. 导入示例 SQL

```sql
INSERT INTO climate_normals (
  location_key,
  month,
  payload,
  source_name,
  source_url,
  reference_period,
  version
) VALUES (
  '104.06,30.65',
  9,
  '{
    "condition": "常年秋季温和",
    "tempMinC": 18,
    "tempMaxC": 26,
    "precipitationMm": 85,
    "windScale": "1-2级",
    "airQuality": "良"
  }'::jsonb,
  '国家气象科学数据中心',
  'http://data.cma.cn/climate/normals_1991_2020',
  '1991-2020',
  'v1.0'
) ON CONFLICT (location_key, month, version) DO UPDATE SET
  payload = EXCLUDED.payload,
  source_name = EXCLUDED.source_name,
  source_url = EXCLUDED.source_url,
  reference_period = EXCLUDED.reference_period,
  imported_at = now();
```

