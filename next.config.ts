import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  agentRules: false,
  // 커버 글꼴 서브셋은 내용이 바뀌면 파일 이름을 바꾸므로 오래 캐시한다
  async headers() {
    return [{ source: '/fonts/cover/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }];
  },
};
export default nextConfig;
