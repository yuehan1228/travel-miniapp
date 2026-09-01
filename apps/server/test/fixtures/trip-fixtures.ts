import type {
  Destination,
  Poi,
  RouteLeg,
  TripPlan,
  WeatherInfo
} from '@travel-miniapp/schemas';

// ============================================================================
// 1. 固定目的地 (成都市)
// ============================================================================

export const FIXTURE_DESTINATION_CHENGDU: Destination = {
  name: '四川省成都市',
  adcode: '510100',
  cityCode: '028',
  location: {
    latitude: 30.659462,
    longitude: 104.065735
  }
};

// ============================================================================
// 2. 固定天气预报 (3天晴/多云/小雨)
// ============================================================================

export const FIXTURE_WEATHER_CHENGDU_3DAYS: WeatherInfo[] = [
  {
    date: '2026-09-10',
    weatherType: 'forecast',
    condition: '晴',
    tempMinC: 20,
    tempMaxC: 29,
    precipitationMm: 0,
    windScale: '1-2级',
    airQuality: '优',
    sourceName: '和风天气',
    sourceUpdatedAt: '2026-09-01T08:00:00Z',
    confidenceNote: '官方多日天气预报'
  },
  {
    date: '2026-09-11',
    weatherType: 'forecast',
    condition: '多云',
    tempMinC: 21,
    tempMaxC: 28,
    precipitationMm: 0,
    windScale: '1-2级',
    airQuality: '良',
    sourceName: '和风天气',
    sourceUpdatedAt: '2026-09-01T08:00:00Z',
    confidenceNote: '官方多日天气预报'
  },
  {
    date: '2026-09-12',
    weatherType: 'forecast',
    condition: '小雨',
    tempMinC: 19,
    tempMaxC: 25,
    precipitationMm: 5,
    windScale: '2-3级',
    airQuality: '优',
    sourceName: '和风天气',
    sourceUpdatedAt: '2026-09-01T08:00:00Z',
    confidenceNote: '官方多日天气预报'
  }
];

// ============================================================================
// 3. 固定 POI 白名单候选集 (成都市 8 个真实 POI)
// ============================================================================

export const FIXTURE_POIS_CHENGDU: Poi[] = [
  {
    provider: 'amap',
    providerPoiId: 'POI_WUHOUCI',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '成都武侯祠博物馆',
    address: '四川省成都市武侯区武侯祠大街231号',
    location: { latitude: 30.64242, longitude: 104.04855 },
    category: 'attraction',
    description: '三国圣地，全国重点文物保护单位。',
    businessHours: { open: '09:00', close: '18:00' },
    rating: 4.8,
    images: ['https://images.amap.com/wuhouci.jpg'],
    tags: ['三国文化', '历史古迹', '博物馆']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_JINLI',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '锦里古街',
    address: '四川省成都市武侯区武侯祠大街231号附1号',
    location: { latitude: 30.64412, longitude: 104.05012 },
    category: 'attraction',
    description: '浓缩成都民俗风情与传统美食的历史文化街区。',
    businessHours: { open: '09:00', close: '22:00' },
    rating: 4.6,
    images: ['https://images.amap.com/jinli.jpg'],
    tags: ['古街', '夜市', '特色小吃']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_DUFU',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '杜甫草堂博物馆',
    address: '四川省成都市青羊区草堂路37号',
    location: { latitude: 30.66012, longitude: 104.02789 },
    category: 'attraction',
    description: '唐代伟大现实主义诗人杜甫流寓成都时的故居。',
    businessHours: { open: '09:00', close: '18:00' },
    rating: 4.7,
    images: ['https://images.amap.com/dufu.jpg'],
    tags: ['历史文化', '园林', '名人故居']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_KUANZAI',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '宽窄巷子',
    address: '四川省成都市青羊区金河路口',
    location: { latitude: 30.66352, longitude: 104.05312 },
    category: 'attraction',
    description: '清朝古街道群落，由宽巷子、窄巷子、井巷子组成。',
    businessHours: { open: '00:00', close: '23:59' },
    rating: 4.6,
    images: ['https://images.amap.com/kuanzhai.jpg'],
    tags: ['历史街区', '休闲漫步', '地标建筑']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_PANDA',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '成都大熊猫繁育研究基地',
    address: '四川省成都市成华区熊猫大道1375号',
    location: { latitude: 30.73356, longitude: 104.14389 },
    category: 'attraction',
    description: '世界著名的大熊猫迁地保护与生态科研基地。',
    businessHours: { open: '07:30', close: '17:00' },
    rating: 4.9,
    images: ['https://images.amap.com/panda.jpg'],
    tags: ['国宝大熊猫', '生态旅游', '亲子必选']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_CHUNXI',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '春熙路步行街',
    address: '四川省成都市锦江区春熙路',
    location: { latitude: 30.65582, longitude: 104.08154 },
    category: 'shopping',
    description: '成都百年商业街，集购物、餐饮、休闲于一体。',
    businessHours: { open: '10:00', close: '22:00' },
    rating: 4.7,
    images: ['https://images.amap.com/chunxi.jpg'],
    tags: ['商业商圈', 'IFS大熊猫', '时尚地标']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_FOOD_HOTPOT',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '蜀九香火锅酒楼(百花店)',
    address: '四川省成都市青羊区百花东街10号',
    location: { latitude: 30.65123, longitude: 104.04123 },
    category: 'food',
    description: '地道老成都牛油火锅，麻辣浓郁，菜品新鲜。',
    businessHours: { open: '11:00', close: '23:00' },
    rating: 4.7,
    images: ['https://images.amap.com/hotpot.jpg'],
    tags: ['正宗火锅', '成都风味', '人气排队']
  },
  {
    provider: 'amap',
    providerPoiId: 'POI_FOOD_CHUAN',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '马旺子·川小馆(太古里店)',
    address: '四川省成都市锦江区东糠市街1号',
    location: { latitude: 30.65345, longitude: 104.08345 },
    category: 'food',
    description: '始于1923年的米其林推荐川菜老字号，经典传统味道。',
    businessHours: { open: '11:30', close: '21:00' },
    rating: 4.8,
    images: ['https://images.amap.com/mawangzi.jpg'],
    tags: ['老字号川菜', '宫保鸡丁', '米其林指南']
  }
];

// ============================================================================
// 4. 固定路线耗时与距离 (Route Legs)
// ============================================================================

export const FIXTURE_ROUTE_LEGS: Record<string, RouteLeg> = {
  'POI_WUHOUCI->POI_JINLI': {
    mode: 'public_transit',
    durationMinutes: 5,
    distanceMeters: 300,
    source: 'route_provider'
  },
  'POI_JINLI->POI_FOOD_HOTPOT': {
    mode: 'public_transit',
    durationMinutes: 15,
    distanceMeters: 1200,
    source: 'route_provider'
  },
  'POI_DUFU->POI_KUANZAI': {
    mode: 'public_transit',
    durationMinutes: 20,
    distanceMeters: 3500,
    source: 'route_provider'
  },
  'POI_PANDA->POI_CHUNXI': {
    mode: 'public_transit',
    durationMinutes: 40,
    distanceMeters: 14000,
    source: 'route_provider'
  },
  'POI_CHUNXI->POI_FOOD_CHUAN': {
    mode: 'public_transit',
    durationMinutes: 5,
    distanceMeters: 400,
    source: 'route_provider'
  }
};

// ============================================================================
// 5. 固定模型有效生成输出 (Valid Structured Plan)
// ============================================================================

export const FIXTURE_VALID_TRIP_PLAN: TripPlan = {
  schemaVersion: 1,
  destination: FIXTURE_DESTINATION_CHENGDU,
  startDate: '2026-09-10',
  endDate: '2026-09-12',
  peopleCount: 2,
  preferences: ['culture', 'food', 'history'],
  pace: 'normal',
  weather: FIXTURE_WEATHER_CHENGDU_3DAYS,
  accommodation: [
    {
      areaName: '春熙路/太古里商圈',
      recommendedReason: '地处市中心，交通便利，餐饮购物配套完善，地铁直达各大景点。',
      location: { latitude: 30.65582, longitude: 104.08154 }
    }
  ],
  days: [
    {
      date: '2026-09-10',
      dayIndex: 1,
      weatherDate: '2026-09-10',
      summary: '三国文化探访与锦里古街夜景体验',
      items: [
        {
          clientId: 'item-d1-1',
          type: 'attraction',
          poiId: 'POI_WUHOUCI',
          name: '成都武侯祠博物馆',
          startTime: '09:30',
          endTime: '12:00',
          description: '参观三国遗迹红墙竹影，领略君臣合祀祠庙的历史底蕴。',
          recommendationReason: '成都标志性历史文化圣地，红墙夹道极具观赏价值。',
          estimatedCostCny: 100,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['建议租用语音讲解器以深入了解三国典故。']
        },
        {
          clientId: 'item-d1-2',
          type: 'attraction',
          poiId: 'POI_JINLI',
          name: '锦里古街',
          startTime: '12:10',
          endTime: '14:30',
          description: '漫步锦里，体验西蜀民俗文化街区的热闹氛围与茶馆文化。',
          recommendationReason: '与武侯祠仅一墙之隔，动线顺畅，是品尝成都小吃的好去处。',
          estimatedCostCny: 60,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['小吃街区游人较多，请注意保管随身物品。']
        },
        {
          clientId: 'item-d1-3',
          type: 'food',
          poiId: 'POI_FOOD_HOTPOT',
          name: '蜀九香火锅酒楼(百花店)',
          startTime: '17:30',
          endTime: '19:30',
          description: '品尝正宗老成都牛油九宫格火锅。',
          recommendationReason: '口碑川味火锅老字号，麻辣鲜香，深受游客与本地人喜爱。',
          estimatedCostCny: 240,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['建议提前取号以减少排队等候时间。']
        }
      ]
    },
    {
      date: '2026-09-11',
      dayIndex: 2,
      weatherDate: '2026-09-11',
      summary: '诗圣故居漫步与宽窄巷子清代街巷探秘',
      items: [
        {
          clientId: 'item-d2-1',
          type: 'attraction',
          poiId: 'POI_DUFU',
          name: '杜甫草堂博物馆',
          startTime: '09:30',
          endTime: '12:00',
          description: '寻访诗圣遗风，欣赏幽静雅致的川西古典园林景致。',
          recommendationReason: '环境清幽，竹林环绕，极具人文气息与诗意。',
          estimatedCostCny: 100,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['大雅堂与茅屋故居为核心参观点。']
        },
        {
          clientId: 'item-d2-2',
          type: 'attraction',
          poiId: 'POI_KUANZAI',
          name: '宽窄巷子',
          startTime: '13:30',
          endTime: '16:30',
          description: '穿梭于宽巷子、窄巷子与井巷子之间，品味老成都的闲适慢生活。',
          recommendationReason: '保存完好的清代川西民居格局，建筑风貌独特。',
          estimatedCostCny: 50,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['巷内有很多非遗文创与特色茶馆，可以坐下体验盖碗茶。']
        }
      ]
    },
    {
      date: '2026-09-12',
      dayIndex: 3,
      weatherDate: '2026-09-12',
      summary: '近距离探访大熊猫与春熙路时尚打卡',
      items: [
        {
          clientId: 'item-d3-1',
          type: 'attraction',
          poiId: 'POI_PANDA',
          name: '成都大熊猫繁育研究基地',
          startTime: '08:00',
          endTime: '12:00',
          description: '早晨前往熊猫基地，观察活泼采食的大熊猫与可爱幼崽。',
          recommendationReason: '成都必打卡世界级地标，早晨是大熊猫最活跃的进食时间。',
          estimatedCostCny: 110,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['园区较大，建议提前规划好游览路线或乘坐观光车。']
        },
        {
          clientId: 'item-d3-2',
          type: 'attraction',
          poiId: 'POI_CHUNXI',
          name: '春熙路步行街',
          startTime: '14:00',
          endTime: '17:00',
          description: '在繁华的春熙路与IFS爬墙大熊猫雕塑合影留念，体验现代都市活力。',
          recommendationReason: '成都时尚中心，购物与打卡绝佳地。',
          estimatedCostCny: 0,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['IFS 7楼空中花园可近距离拍摄大熊猫头部正脸。']
        },
        {
          clientId: 'item-d3-3',
          type: 'food',
          poiId: 'POI_FOOD_CHUAN',
          name: '马旺子·川小馆(太古里店)',
          startTime: '17:30',
          endTime: '19:30',
          description: '享用精致米其林推荐经典川菜晚餐。',
          recommendationReason: '老字号正宗川菜，环境典雅，菜品精致可口。',
          estimatedCostCny: 260,
          costBasis: 'model_estimate',
          businessHoursStatus: 'verified',
          tips: ['宫保茄茄虾球与毛血旺为招牌必点。']
        }
      ]
    }
  ],
  budget: {
    totalEstimatedCny: 1840,
    currency: 'CNY',
    perPersonEstimatedCny: 920,
    categories: [
      { category: '门票与游玩', estimatedCostCny: 360, description: '景点门票及活动预估' },
      { category: '餐饮美食', estimatedCostCny: 760, description: '正餐及小吃预估' },
      { category: '住宿费用', estimatedCostCny: 600, description: '酒店或民宿预估' },
      { category: '市内交通', estimatedCostCny: 120, description: '公共交通与打车预估' }
    ],
    notes: ['费用为预估参考值，实际花销视个人消费习惯而定。']
  },
  transportation: [
    {
      type: 'public_transit',
      title: '市内公共交通建议',
      description: '成都市内地铁线网发达，推荐使用天府通小程序扫码乘车。',
      tips: ['高峰期春熙路站客流量较大，请注意错峰出行。']
    }
  ],
  tips: [
    '成都市内大部分景点需提前在官方微信公众号实名预约购票。',
    '品尝川菜如不耐辣，点餐时可告知服务员微辣或免辣。'
  ],
  dataNotices: []
};

// ============================================================================
// 6. 固定模型非法输出 (用于校验拦截与修复失败测试)
// ============================================================================

export const FIXTURE_INVALID_TRIP_PLAN_UNKNOWN_POI: TripPlan = {
  ...FIXTURE_VALID_TRIP_PLAN,
  days: [
    {
      date: '2026-09-10',
      dayIndex: 1,
      weatherDate: '2026-09-10',
      summary: '虚构 POI 测试日程',
      items: [
        {
          clientId: 'item-err-1',
          type: 'attraction',
          poiId: 'HALLUCINATED_NON_EXISTENT_POI_ID_9999',
          name: '虚构的魔法乐园',
          startTime: '09:00',
          endTime: '12:00',
          description: '这是一个模型凭空编造的未授权地点。',
          recommendationReason: '模型幻觉。',
          costBasis: 'model_estimate',
          businessHoursStatus: 'unknown',
          tips: []
        }
      ]
    }
  ]
};
