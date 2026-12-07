import type { Metadata } from 'next';
import { Providers } from '@/app/providers';
import { coverMincho, coverSerif } from '@/covers/fonts';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@astryxdesign/theme-neutral/theme.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'filmstrip',
  description: '사진에 촬영 정보를 더하는 편집기',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // 커버 글꼴은 서버 트리(여기)에서 써야 next/font가 첫 HTML에 미리 받기 링크를 붙인다(클라이언트 컴포넌트에서만 쓰면 CSS를 읽은 뒤에야 받는다)
  return <html lang="ko" data-theme="light" data-astryx-theme="neutral" className={`${coverSerif.variable} ${coverMincho.variable}`}><body><Providers>{children}</Providers></body></html>;
}
