import type { Metadata } from 'next';
import { Providers } from '@/app/providers';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@astryxdesign/theme-neutral/theme.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'filmstrip',
  description: '사진에 촬영 정보를 더하는 편집기',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko" data-theme="light" data-astryx-theme="neutral"><body><Providers>{children}</Providers></body></html>;
}
