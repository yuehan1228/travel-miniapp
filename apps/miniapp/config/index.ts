import { defineConfig, type UserConfigExport } from '@tarojs/cli';

export default defineConfig(async (merge, { command, mode }) => {
  const isProd = process.env.NODE_ENV === 'production' || mode === 'production';

  const baseConfig: UserConfigExport = {
    projectName: 'travel-miniapp',
    date: '2026-08-31',
    designWidth: 750,
    sourceRoot: 'src',
    outputRoot: 'dist',
    framework: 'react',
    compiler: 'webpack5',
    plugins: ['@tarojs/plugin-platform-weapp'],
    mini: {
      postcss: {
        pxtransform: {
          enable: true,
          config: {}
        },
        cssModules: {
          enable: false
        }
      },
      optimizeMainPackage: {
        enable: true
      },
      miniCssExtractPluginOption: {
        ignoreOrder: true
      }
    }
  };

  if (isProd) {
    return merge({}, baseConfig, {
      mini: {
        enableSourceMap: false
      }
    });
  }

  return merge({}, baseConfig, {
    mini: {
      enableSourceMap: false
    }
  });
});

