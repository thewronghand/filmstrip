import type { Metadata } from 'next';
import { preload } from 'react-dom';
import { Providers } from '@/app/providers';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@astryxdesign/theme-neutral/theme.css';
import './globals.css';
import '@/covers/fonts.css';

// 커버 글꼴(첫 화면 커버 것과, 넘기자마자 비어 보이지 않도록 다른 커버의 작은 서브셋도)은 CSS를 다 읽기 전에 받기 시작한다(사진과 같은 순간에 출발). 경로는 @/covers/fonts.css의 src와 함께 바꾼다
const COVER_FONTS = ['/fonts/cover/newsreader-opsz-basic.woff2', '/fonts/cover/shippori-mincho-800-takayama.woff2', '/fonts/cover/dseg14-classic-bold-0.46.woff2', '/fonts/cover/shippori-mincho-800-honmaru.woff2', '/fonts/cover/shippori-mincho-500-honmaru.woff2'];

export const metadata: Metadata = {
  title: 'filmstrip',
  description: '사진에 촬영 정보를 더하는 편집기',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  COVER_FONTS.forEach((href) => preload(href, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' }));
  return <html lang="ko" data-theme="light" data-astryx-theme="neutral"><body><Providers>{children}</Providers></body></html>;
}
