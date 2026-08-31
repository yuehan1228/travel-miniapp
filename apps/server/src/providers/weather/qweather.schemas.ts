export interface QWeatherDailyItem {
  fxDate: string;
  tempMax: string;
  tempMin: string;
  textDay: string;
  textNight?: string;
  precip?: string;
  windScaleDay?: string;
  windDirDay?: string;
  humidity?: string;
  uvIndex?: string;
}

export interface QWeatherDailyResponse {
  code: string;
  updateTime?: string;
  fxLink?: string;
  daily?: QWeatherDailyItem[];
  refer?: {
    sources?: string[];
    license?: string[];
  };
}

