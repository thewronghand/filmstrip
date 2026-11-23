import type { TextSlot } from '@/lib/slots';

export type CaptionLayoutId = 'classic' | 'film' | 'camera' | 'photographer';
export type CaptionField = 'settings' | 'photographer' | 'date' | 'camera' | 'lens' | 'film' | 'iso';

interface CaptionSlotDefinition {
  label: string;
  fields: readonly CaptionField[];
  separator: string;
}

interface CaptionLayoutPreset {
  label: string;
  slots: Record<TextSlot, CaptionSlotDefinition>;
  autoLogoOrder: readonly ('camera' | 'film')[];
}

export const CAPTION_LAYOUT_PRESETS: Record<CaptionLayoutId, CaptionLayoutPreset> = {
  classic: {
    label: '기본',
    slots: {
      topLeft: { label: '촬영 설정', fields: ['settings'], separator: '' },
      bottomLeft: { label: '촬영자와 날짜', fields: ['photographer', 'date'], separator: ' · ' },
      topRight: { label: '카메라 기종', fields: ['camera'], separator: '' },
      bottomRight: { label: '렌즈와 필름', fields: ['lens', 'film'], separator: ' / ' },
    },
    autoLogoOrder: ['camera', 'film'],
  },
  film: {
    label: '필름 중심',
    slots: {
      topLeft: { label: '필름', fields: ['film'], separator: '' },
      bottomLeft: { label: '촬영 설정', fields: ['settings'], separator: '' },
      topRight: { label: '카메라 기종', fields: ['camera'], separator: '' },
      bottomRight: { label: '촬영 날짜', fields: ['date'], separator: '' },
    },
    autoLogoOrder: ['film', 'camera'],
  },
  camera: {
    label: '카메라 중심',
    slots: {
      topLeft: { label: '카메라 기종', fields: ['camera'], separator: '' },
      bottomLeft: { label: '렌즈', fields: ['lens'], separator: '' },
      topRight: { label: '촬영 설정', fields: ['settings'], separator: '' },
      bottomRight: { label: '필름과 날짜', fields: ['film', 'date'], separator: ' · ' },
    },
    autoLogoOrder: ['camera', 'film'],
  },
  photographer: {
    label: '촬영자 강조',
    slots: {
      topLeft: { label: '촬영자', fields: ['photographer'], separator: '' },
      bottomLeft: { label: '촬영 날짜', fields: ['date'], separator: '' },
      topRight: { label: '카메라 기종', fields: ['camera'], separator: '' },
      bottomRight: { label: '필름과 ISO', fields: ['film', 'iso'], separator: ' · ' },
    },
    autoLogoOrder: ['camera', 'film'],
  },
};

export const CAPTION_LAYOUT_OPTIONS = (Object.keys(CAPTION_LAYOUT_PRESETS) as CaptionLayoutId[])
  .map((value) => ({ value, label: CAPTION_LAYOUT_PRESETS[value].label }));

export function parseCaptionLayout(value: unknown): CaptionLayoutId {
  return value === 'film' || value === 'camera' || value === 'photographer' ? value : 'classic';
}
