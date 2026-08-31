import type { PropsWithChildren } from 'react';
import { useLaunch } from '@tarojs/taro';
import { login } from './services/auth.ts';
import './app.scss';

export default function App({ children }: PropsWithChildren) {
  useLaunch(() => {
    login().catch((error) => {
      console.warn('Initial background login failed:', error);
    });
  });

  return children;
}
