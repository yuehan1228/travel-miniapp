import type { PoiCategory } from '@travel-miniapp/schemas';

export function mapAmapTypeCodeToCategory(typecode?: string, typeText?: string): PoiCategory {
  if (typecode) {
    // 110200~110208: 博物馆/展览馆
    if (typecode.startsWith('1102')) return 'museum';
    // 110100~110106: 公园广场/动植物园
    if (typecode.startsWith('1101')) return 'park';
    // 110000~119999: 风景名胜/旅游景点
    if (typecode.startsWith('11')) return 'attraction';
    // 050000~059999: 餐饮美食
    if (typecode.startsWith('05')) return 'food';
    // 060000~069999: 购物服务
    if (typecode.startsWith('06')) return 'shopping';
    // 080000~089999: 休闲娱乐
    if (typecode.startsWith('08')) return 'entertainment';
    // 150000~159999: 交通设施服务
    if (typecode.startsWith('15')) return 'transport_hub';
    // 190000~199999: 地名地标/大厦
    if (typecode.startsWith('19')) return 'landmark';
  }

  if (typeText) {
    if (typeText.includes('博物馆') || typeText.includes('纪念馆') || typeText.includes('美术馆') || typeText.includes('展览馆')) {
      return 'museum';
    }
    if (typeText.includes('公园') || typeText.includes('动物园') || typeText.includes('植物园')) {
      return 'park';
    }
    if (typeText.includes('风景名胜') || typeText.includes('景区') || typeText.includes('景点') || typeText.includes('古镇')) {
      return 'attraction';
    }
    if (typeText.includes('美食') || typeText.includes('餐饮') || typeText.includes('餐厅') || typeText.includes('小吃')) {
      return 'food';
    }
    if (typeText.includes('购物') || typeText.includes('商场') || typeText.includes('商业街') || typeText.includes('百货')) {
      return 'shopping';
    }
    if (typeText.includes('娱乐') || typeText.includes('影院') || typeText.includes('剧院') || typeText.includes('KTV')) {
      return 'entertainment';
    }
    if (typeText.includes('火车站') || typeText.includes('机场') || typeText.includes('地铁站') || typeText.includes('客运站')) {
      return 'transport_hub';
    }
    if (typeText.includes('地标') || typeText.includes('建筑') || typeText.includes('大厦') || typeText.includes('广场')) {
      return 'landmark';
    }
  }

  return 'other';
}

export function getAmapTypesForCategory(category?: PoiCategory): string | undefined {
  if (!category) return undefined;

  switch (category) {
    case 'attraction':
      return '110000|110100|110200';
    case 'museum':
      return '110200';
    case 'park':
      return '110100';
    case 'food':
      return '050000';
    case 'shopping':
      return '060000';
    case 'entertainment':
      return '080000';
    case 'transport_hub':
      return '150000';
    case 'landmark':
      return '190000';
    default:
      return undefined;
  }
}

