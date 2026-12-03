import { describe, expect, it } from 'vitest';
import { glowFromPlaceholder, PLACEHOLDER_GLOW_CACHE_LIMIT } from '@/lib/glow-image';

// node 환경(Image 없음) — 계산 결과는 null이지만 캐시 키·상한만 확인한다
describe('placeholder glow cache', () => {
  it('caches by photo id, recomputes when the placeholder changes and keeps a bounded size', () => {
    const first = glowFromPlaceholder('a', 'data:image/jpeg;base64,AA');
    expect(glowFromPlaceholder('a', 'data:image/jpeg;base64,AA')).toBe(first);
    const changed = glowFromPlaceholder('a', 'data:image/jpeg;base64,BB');
    expect(changed).not.toBe(first);
    const kept = glowFromPlaceholder('b', 'data:image/jpeg;base64,AA');
    for (let i = 0; i < PLACEHOLDER_GLOW_CACHE_LIMIT; i++) glowFromPlaceholder(`fill-${i}`, 'data:image/jpeg;base64,AA');
    // 가장 오래된 a·b는 밀려나 다시 계산된다
    expect(glowFromPlaceholder('a', 'data:image/jpeg;base64,BB')).not.toBe(changed);
    expect(glowFromPlaceholder('b', 'data:image/jpeg;base64,AA')).not.toBe(kept);
  });
});
