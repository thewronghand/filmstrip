'use client';

import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { LayerProvider } from '@astryxdesign/core/Layer';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export function Providers({ children }: Readonly<{ children: React.ReactNode }>) {
  return <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}><Theme theme={neutralTheme} mode="light"><LayerProvider toast={{ position: 'topEnd', maxVisible: 3 }}>{children}</LayerProvider></Theme></InternationalizationProvider>;
}
