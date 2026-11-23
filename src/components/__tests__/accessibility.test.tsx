import { renderToStaticMarkup } from 'react-dom/server';
import { TextInput } from '@astryxdesign/core/TextInput';
import { expect, it } from 'vitest';
import { ActionButton } from '@/components/ActionButton';
import { StripEditor } from '@/components/StripEditor';
import { calculateLayout } from '@/lib/layout';
import type { CaptionLayoutId } from '@/lib/caption-presets';
import { deriveSlots } from '@/lib/slots';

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
] as [CaptionLayoutId, string[]][])('labels strip triggers for the %s preset', (preset, labels) => {
  const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' }, { layout: preset });
  const html = renderToStaticMarkup(<StripEditor layout={calculateLayout(6000, 4000)} slots={slots} overrides={{ layout: preset }} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
  for (const label of labels) expect(html).toContain(`aria-label="수정: ${label}"`);
});
it('exposes five named strip triggers, including empty cells', () => {
  const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '' });
  const html = renderToStaticMarkup(<StripEditor layout={calculateLayout(6000, 4000)} slots={slots} overrides={{}} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
  for (const label of ['촬영 설정', '촬영자와 날짜', '카메라 기종', '렌즈와 필름', '로고']) expect(html).toContain(`aria-label="수정: ${label}"`);
});
