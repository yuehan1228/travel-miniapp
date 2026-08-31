import type { Destination, Poi, PoiSearchInput } from '@travel-miniapp/schemas';

export interface MapProvider {
  normalizeDestination(input: string): Promise<Destination>;
  searchPois(input: PoiSearchInput): Promise<Poi[]>;
  getPoi(providerPoiId: string): Promise<Poi | null>;
}

export class StubMapProvider implements MapProvider {
  constructor(
    private readonly defaultDestination?: Destination,
    private readonly defaultPois: Poi[] = []
  ) {}

  async normalizeDestination(input: string): Promise<Destination> {
    if (this.defaultDestination) {
      return this.defaultDestination;
    }

    return {
      name: input.trim() || '成都市',
      adcode: '510100',
      cityCode: '028',
      location: {
        latitude: 30.5728,
        longitude: 104.0668
      }
    };
  }

  async searchPois(input: PoiSearchInput): Promise<Poi[]> {
    if (this.defaultPois.length > 0) {
      if (input.category) {
        return this.defaultPois.filter((p) => p.category === input.category);
      }
      return this.defaultPois;
    }

    // Return basic stub POIs
    return [
      {
        provider: 'stub_map',
        providerPoiId: 'stub_poi_001',
        cityAdcode: input.adcode ?? '510100',
        cityName: input.destination ?? '成都市',
        name: '锦里古街',
        address: '四川省成都市武侯区武侯祠大街231号附1号',
        location: { latitude: 30.6454, longitude: 104.0504 },
        category: 'attraction',
        description: '成都知名古街，具有浓厚的三国文化与成都民俗风情。',
        businessHours: '全天开放',
        rating: 4.5,
        images: ['https://example.com/jinli.jpg'],
        tags: ['古街', '美食', '夜景'],
        sourceUpdatedAt: new Date().toISOString()
      },
      {
        provider: 'stub_map',
        providerPoiId: 'stub_poi_002',
        cityAdcode: input.adcode ?? '510100',
        cityName: input.destination ?? '成都市',
        name: '成都大熊猫繁育研究基地',
        address: '四川省成都市成华区熊猫大道1375号',
        location: { latitude: 30.7337, longitude: 104.1448 },
        category: 'attraction',
        description: '世界著名的大熊猫迁地保护基地、科研繁育基地。',
        businessHours: '07:30-18:00',
        rating: 4.8,
        images: ['https://example.com/panda.jpg'],
        tags: ['大熊猫', '亲子', '自然'],
        sourceUpdatedAt: new Date().toISOString()
      }
    ];
  }

  async getPoi(providerPoiId: string): Promise<Poi | null> {
    const found = this.defaultPois.find((p) => p.providerPoiId === providerPoiId);
    if (found) {
      return found;
    }

    if (providerPoiId === 'stub_poi_001') {
      return {
        provider: 'stub_map',
        providerPoiId: 'stub_poi_001',
        cityAdcode: '510100',
        cityName: '成都市',
        name: '锦里古街',
        address: '四川省成都市武侯区武侯祠大街231号附1号',
        location: { latitude: 30.6454, longitude: 104.0504 },
        category: 'attraction',
        description: '成都知名古街，具有浓厚的三国文化与成都民俗风情。',
        businessHours: '全天开放',
        rating: 4.5,
        images: ['https://example.com/jinli.jpg'],
        tags: ['古街', '美食', '夜景'],
        sourceUpdatedAt: new Date().toISOString()
      };
    }

    return null;
  }
}

