import localFont from 'next/font/local';

// 커버 글꼴(변수 --font-cover-serif·--font-cover-mincho는 app/layout.tsx의 <html>에 건다) — 커버에 실제로 쓰는 글자만 남긴 서브셋을 직접 서빙한다(next/font가 미리 받기·대체 글꼴 크기 보정을 붙인다).
// 원본: Newsreader(OFL, 기본 라틴·°·문장부호, opsz 전체·wght 400~600), Shippori Mincho ExtraBold(OFL, 高山歩車分離式만). 글자를 바꾸면 서브셋을 다시 만든다.
export const coverSerif = localFont({ src: './newsreader-opsz-basic.woff2', weight: '400 600', variable: '--font-cover-serif', display: 'swap' });
export const coverMincho = localFont({ src: './shippori-mincho-800-takayama.woff2', weight: '800', variable: '--font-cover-mincho', display: 'swap', adjustFontFallback: false });
