'use client';

import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { isImeKeyEvent } from '@astryxdesign/core/utils';
import { useState, type KeyboardEvent } from 'react';
import { CAPTION_LAYOUT_PRESETS, parseCaptionLayout } from '@/lib/caption-presets';
import type { FrameLayout, Rect } from '@/lib/layout';
import type { FrameSlots, LogoOverride, SlotOverrides, TextSlot } from '@/lib/slots';

const textSlots: TextSlot[] = ['topLeft', 'bottomLeft', 'topRight', 'bottomRight'];

interface Props {
  layout: FrameLayout;
  slots: FrameSlots;
  overrides: SlotOverrides;
  hasCameraLogo: boolean;
  hasFilmLogo: boolean;
  onText: (slot: TextSlot, value: string) => void;
  onLogo: (value: LogoOverride | undefined) => void;
  onReset: (slot: TextSlot | 'logo') => void;
}

export function StripEditor({ layout, slots, overrides, hasCameraLogo, hasFilmLogo, onText, onLogo, onReset }: Props) {
  const [active, setActive] = useState<TextSlot | 'logo' | null>(null);
  const definition = CAPTION_LAYOUT_PRESETS[parseCaptionLayout(overrides.layout)];
  const labels: Record<TextSlot | 'logo', string> = {
    topLeft: definition.slots.topLeft.label, bottomLeft: definition.slots.bottomLeft.label,
    topRight: definition.slots.topRight.label, bottomRight: definition.slots.bottomRight.label, logo: '로고',
  };
  const choice = !overrides.logo ? 'auto' : overrides.logo.kind === 'source' ? overrides.logo.source : overrides.logo.kind;
  const logoOptions = [
    { value: 'auto', label: '자동' }, { value: 'camera', label: '카메라 로고', disabled: !hasCameraLogo },
    { value: 'film', label: '필름 로고', disabled: !hasFilmLogo }, { value: 'text', label: '텍스트' }, { value: 'none', label: '없음' },
  ];
  function setLogo(value: string) {
    if (value === 'auto') onLogo(undefined);
    else if (value === 'camera' || value === 'film') onLogo({ kind: 'source', source: value });
    else if (value === 'text') onLogo({ kind: 'text', text: slots.logo.kind === 'text' ? slots.logo.text : '' });
    else onLogo({ kind: 'none' });
  }
  function closeOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !isImeKeyEvent(event.nativeEvent)) { event.preventDefault(); event.stopPropagation(); setActive(null); }
  }
  function reset(key: TextSlot | 'logo') {
    return <IconButton label={`자동으로 되돌리기: ${labels[key]}`} tooltip="자동으로 되돌리기" variant="ghost" size="lg" icon={<Icon icon={ArrowUturnLeftIcon} />} onClick={() => onReset(key)} />;
  }
  function position(rect: Rect) {
    return { left: `${rect.x / layout.width * 100}%`, top: `${rect.y / layout.height * 100}%`, width: `${rect.width / layout.width * 100}%`, height: `${rect.height / layout.height * 100}%` };
  }
  function editor(key: TextSlot | 'logo') {
    const content = key === 'logo'
      ? <VStack gap={3} className="slot-popover-content">
          <Selector size="lg" label="로고" value={choice} options={logoOptions} onChange={setLogo} />
          {overrides.logo?.kind === 'text' && <TextInput size="lg" label="로고 텍스트" aria-label="로고 텍스트" value={overrides.logo.text} hasAutoFocus onKeyDown={closeOnEnter} onChange={(text) => onLogo({ kind: 'text', text })} />}
          {overrides.logo !== undefined && <HStack className="slot-reset">{reset('logo')}</HStack>}
        </VStack>
      : <HStack gap={2} className="slot-popover-content">
          <TextInput size="lg" label={labels[key]} aria-label={labels[key]} value={slots[key]} hasAutoFocus onKeyDown={closeOnEnter} onChange={(value) => onText(key, value)} />
          {overrides[key] !== undefined && reset(key)}
        </HStack>;
    return <Popover key={key} label={`${labels[key]} 수정`} isModal={false} isOpen={active === key} onOpenChange={(open) => setActive((current) => open ? key : current === key ? null : current)} width={280} content={content}>
      {(trigger) => <Button {...trigger} label={`수정: ${labels[key]}`} variant="ghost" className="slot-hit" style={position(layout.regions[key])}><VisuallyHidden>{`수정: ${labels[key]}`}</VisuallyHidden></Button>}
    </Popover>;
  }
  return <>{textSlots.map(editor)}{editor('logo')}</>;
}
