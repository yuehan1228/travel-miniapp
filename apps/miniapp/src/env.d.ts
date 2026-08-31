/// <reference types="@tarojs/taro" />
/// <reference types="@tarojs/plugin-platform-weapp" />

declare namespace NodeJS {
  interface ProcessEnv {
    TARO_APP_API_BASE_URL?: string;
  }
}
