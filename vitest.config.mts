import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)), 'next/font/local': fileURLToPath(new URL('./src/test/next-font-local.ts', import.meta.url)) } },
  // 커버 사진 같은 정적 이미지 import를 Next처럼 StaticImageData 모양으로(크기·흐린 미리보기는 시험용 값)
  plugins: [{
    name: 'static-image-import',
    enforce: 'pre',
    load(id) {
      if (/\.(jpe?g|png|webp|avif)$/.test(id)) return `export default { src: ${JSON.stringify(id)}, width: 2, height: 3, blurDataURL: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' };`;
      return undefined;
    },
  }],
  test: { environment: 'node' },
});
