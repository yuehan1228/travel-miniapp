export interface AMapGeocodeItem {
  formatted_address?: string;
  country?: string;
  province?: string;
  citycode?: string | any[];
  city?: string | any[];
  district?: string | any[];
  adcode?: string;
  street?: string | any[];
  number?: string | any[];
  location?: string;
  level?: string;
}

export interface AMapGeocodeResponse {
  status: string;
  info: string;
  infocode: string;
  count?: string;
  geocodes?: AMapGeocodeItem[];
}

export interface AMapPhotoItem {
  title?: string | any[];
  url?: string;
}

export interface AMapBizExt {
  rating?: string | any[];
  cost?: string | any[];
  open_time?: string | any[];
}

export interface AMapPoiItem {
  id: string;
  name: string;
  type?: string;
  typecode?: string;
  address?: string | any[];
  location?: string;
  tel?: string | any[];
  pcode?: string;
  pname?: string;
  citycode?: string | any[];
  cityname?: string;
  adcode?: string;
  adname?: string;
  biz_ext?: AMapBizExt | any[];
  photos?: AMapPhotoItem[];
}

export interface AMapPlaceResponse {
  status: string;
  count?: string;
  info: string;
  infocode: string;
  pois?: AMapPoiItem[];
}

