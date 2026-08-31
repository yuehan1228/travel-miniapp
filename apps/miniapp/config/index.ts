import { defineConfig } from '@tarojs/cli';

export default defineConfig({
  projectName: 'travel-miniapp',
  date: '2026-08-31',
  designWidth: 750,
  sourceRoot: 'src',
  outputRoot: 'dist',
  framework: 'react',
  compiler: 'webpack5',
  plugins: ['@tarojs/plugin-platform-weapp']
});
