import { renderToStaticMarkup } from 'react-dom/server';
import { TextInput } from '@astryxdesign/core/TextInput';
import { expect, it } from 'vitest';
import { ActionButton } from '@/components/ActionButton';
import { StripEditor } from '@/components/StripEditor';
import { calculateLayout } from '@/lib/layout';
import { deriveSlots } from '@/lib/slots';
import { BUILTIN_STRIP_DESIGNS, type LegacyLayoutId, type StripDesign } from '@/lib/strip-design';

it('gives actions and preset fields explicit accessible names', () => {
  const button = renderToStaticMarkup(<ActionButton label="카메라 추가" />);
  const field = renderToStaticMarkup(<TextInput label="브랜드" aria-label="브랜드" value="" />);
  expect(button).toContain('aria-label="카메라 추가"');
  expect(field).toContain('aria-label="브랜드"');
  expect(field).toMatch(/<label[^>]*for="[^"]+"/);
});
it.each([
  ['film', ['필름', '촬영 설정', '카메라 기종', '촬영 날짜', '로고']],
  ['camera', ['카메라 기종', '렌즈', '촬영 설정', '필름과 날짜', '로고']],
  ['photographer', ['촬영자', '촬영 날짜', '카메라 기종', '필름과 ISO', '로고']],
] as [LegacyLayoutId, string[]][])('labels strip triggers for the %s preset', (preset, labels) => {
  // 구버전 layout ID와 디자인 스냅숏 모두 같은 이름
  for (const overrides of [{ layout: preset }, { design: BUILTIN_STRIP_DESIGNS[preset], designId: preset }]) {
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' }, overrides);
    const html = renderToStaticMarkup(<StripEditor layout={calculateLayout(6000, 4000, slots)} slots={slots} overrides={overrides} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
    for (const label of labels) expect(html).toContain(`aria-label="수정: ${label}"`);
  }
});
it('exposes five named strip triggers, including empty cells', () => {
  const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
  const html = renderToStaticMarkup(<StripEditor layout={calculateLayout(6000, 4000, slots)} slots={slots} overrides={{}} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
  for (const label of ['촬영 설정', '촬영자와 날짜', '카메라 기종', '렌즈와 필름', '로고']) expect(html).toContain(`aria-label="수정: ${label}"`);
});
it('gives each of two logos its own trigger and keeps triggers for lines hidden by the fit', () => {
  const two: StripDesign = { ...BUILTIN_STRIP_DESIGNS.classic, id: 'two', logos: [{ source: 'camera', priority: 1 }, { source: 'film', priority: 1 }] };
  const slots = deriveSlots({ date: '2026-11-16', iso: '', aperture: '', shutter: '', photographer: 'a'.repeat(80), camera: { id: 'c', brand: 'C', model: 'M', lens: '' } }, { design: two });
  // 측정 폭이 커서 왼쪽 아래 줄(촬영자·날짜)이 통째로 빠진다
  const layout = calculateLayout(6000, 4000, slots, (text) => text.length * 0.2);
  expect(layout.texts.bottomLeft).toBe('');
  const html = renderToStaticMarkup(<StripEditor layout={layout} slots={slots} overrides={{ design: two }} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
  expect(html).toContain('aria-label="수정: 왼쪽 로고"');
  expect(html).toContain('aria-label="수정: 오른쪽 로고"');
  expect(html).toContain('aria-label="수정: 촬영자와 날짜"');
  expect(html).toContain('aria-label="수정: 촬영 설정"');
});
