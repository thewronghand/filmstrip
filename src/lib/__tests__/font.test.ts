import { afterEach, expect, it, vi } from 'vitest';
import { loadFrameFonts } from '@/lib/font';

afterEach(() => vi.unstubAllGlobals());
it('loads the required weights and the actual text before drawing', async () => {
  const load = vi.fn().mockResolvedValue([{}]);
  vi.stubGlobal('document', { fonts: { load } });
  await loadFrameFonts({ topLeft: 'ISO100', bottomLeft: '촬영자', topRight: 'Kyocera', bottomRight: '렌즈', logo: { kind: 'text', text: '로고' } });
  expect(load).toHaveBeenCalledWith('600 100px "Pretendard Variable", sans-serif', 'ISO100 Kyocera');
  expect(load).toHaveBeenCalledWith('400 100px "Pretendard Variable", sans-serif', '촬영자 렌즈');
  expect(load).toHaveBeenCalledWith('700 100px "Pretendard Variable", sans-serif', '로고 ');
});
it('reports a font that cannot be loaded', async () => {
  vi.stubGlobal('document', { fonts: { load: vi.fn().mockResolvedValue([]) } });
  await expect(loadFrameFonts({ topLeft: '', bottomLeft: '', topRight: '', bottomRight: '', logo: { kind: 'none' } })).rejects.toThrow();
});
it('does not fail when the logo text has only glyphs missing from Pretendard', async () => {
  // 실제 브라우저처럼 Pretendard에 있는 글자(공백 포함)가 하나도 없으면 빈 배열을 돌려준다
  const load = vi.fn((_font: string, text: string) => Promise.resolve(/\s/.test(text) ? [{}] : []));
  vi.stubGlobal('document', { fonts: { load } });
  await expect(loadFrameFonts({ topLeft: '', bottomLeft: '', topRight: '', bottomRight: '', logo: { kind: 'text', text: '📷' } })).resolves.toBeUndefined();
});
