'use client';

import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { isImeKeyEvent } from '@astryxdesign/core/utils';
import { useState, type KeyboardEvent } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { logoHitRect, type FrameLayout, type Rect } from '@/lib/layout';
import type { FrameSlots, LogoKey, LogoOverride, SlotOverrides, TextSlot } from '@/lib/slots';
import { fieldLabel, lineLabel, resolveStripDesign } from '@/lib/strip-design';

const textSlots: TextSlot[] = ['topLeft', 'bottomLeft', 'topRight', 'bottomRight'];

interface Props {
  layout: FrameLayout;
  slots: FrameSlots;
  overrides: SlotOverrides;
  hasCameraLogo: boolean;
  hasFilmLogo: boolean;
  onText: (slot: TextSlot, value: string) => void;
  onLogo: (key: LogoKey, value: LogoOverride | undefined) => void;
  onReset: (slot: TextSlot | LogoKey) => void;
}
type SlotKey = TextSlot | LogoKey;

/** 맞춤으로 이 줄에서 빠진 요소 안내 — 입력값은 전체 문구 그대로 둔다(고치면 직접 수정 줄이 되어 다시 보인다). */
export function hiddenLineHint(layout: Pick<FrameLayout, 'hidden'>, slot: TextSlot): string {
  const fields = [...new Set(layout.hidden.flatMap((item) => item.kind === 'field' && item.slot === slot ? [fieldLabel(item.field)] : []))];
  return fields.length ? `좁아서 숨김: ${fields.join(', ')}` : '';
}

export function StripEditor({ layout, slots, overrides, hasCameraLogo, hasFilmLogo, onText, onLogo, onReset }: Props) {
  const [active, setActive] = useState<SlotKey | null>(null);
  const design = resolveStripDesign(overrides);
  // 로고가 둘이면 칸마다 따로 고른다(누른 로고만 바뀜)
  const labels: Record<SlotKey, string> = {
    topLeft: lineLabel(design, 'topLeft'), bottomLeft: lineLabel(design, 'bottomLeft'),
    topRight: lineLabel(design, 'topRight'), bottomRight: lineLabel(design, 'bottomRight'),
    logo: design.logos.length > 1 ? '왼쪽 로고' : '로고', logo2: '오른쪽 로고',
  };
  const logoOptions = [
    { value: 'auto', label: '자동' }, { value: 'camera', label: '카메라 로고', disabled: !hasCameraLogo },
    { value: 'film', label: '필름 로고', disabled: !hasFilmLogo }, { value: 'text', label: '텍스트' }, { value: 'none', label: '없음' },
  ];
  function choice(key: LogoKey): string {
    const override = overrides[key];
    return !override ? 'auto' : override.kind === 'source' ? override.source : override.kind;
  }
  function setLogo(key: LogoKey, value: string) {
    const current = slots[key];
    if (value === 'auto') onLogo(key, undefined);
    else if (value === 'camera' || value === 'film') onLogo(key, { kind: 'source', source: value });
    else if (value === 'text') onLogo(key, { kind: 'text', text: current?.kind === 'text' ? current.text : '' });
    else onLogo(key, { kind: 'none' });
  }
  function closeOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !isImeKeyEvent(event.nativeEvent)) { event.preventDefault(); event.stopPropagation(); setActive(null); }
  }
  function reset(key: SlotKey) {
    return <IconButton label={`자동으로 되돌리기: ${labels[key]}`} tooltip="자동으로 되돌리기" variant="ghost" size="lg" icon={<Icon icon={ArrowUturnLeftIcon} />} onClick={() => onReset(key)} />;
  }
  function position(rect: Rect) {
    return { left: `${rect.x / layout.width * 100}%`, top: `${rect.y / layout.height * 100}%`, width: `${rect.width / layout.width * 100}%`, height: `${rect.height / layout.height * 100}%` };
  }
  const hiddenHint = (slot: TextSlot) => hiddenLineHint(layout, slot);
  /** rect가 없으면(빈 곳이 모자란 로고 칸) 띠 아래에 보이는 버튼으로 같은 팝오버를 연다. */
  function editor(key: SlotKey, rect: Rect | null) {
    const logoKey = key === 'logo' || key === 'logo2' ? key : null;
    const override = logoKey ? overrides[logoKey] : undefined;
    const content = logoKey
      ? <VStack gap={3} className="slot-popover-content">
          <Selector size="lg" label={labels[logoKey]} value={choice(logoKey)} options={logoOptions} onChange={(value) => setLogo(logoKey, value)} />
          {override?.kind === 'text' && <TextInput size="lg" label="로고 텍스트" aria-label="로고 텍스트" value={override.text} hasAutoFocus onKeyDown={closeOnEnter} onChange={(text) => onLogo(logoKey, { kind: 'text', text })} />}
          {override !== undefined && <HStack className="slot-reset">{reset(logoKey)}</HStack>}
        </VStack>
      : <VStack gap={2}>
          <HStack gap={2} className="slot-popover-content">
            <TextInput size="lg" label={labels[key]} aria-label={labels[key]} value={slots[key as TextSlot]} hasAutoFocus onKeyDown={closeOnEnter} onChange={(value) => onText(key as TextSlot, value)} />
            {overrides[key as TextSlot] !== undefined && reset(key)}
          </HStack>
          {hiddenHint(key as TextSlot) && <Text as="p" type="supporting">{hiddenHint(key as TextSlot)}</Text>}
        </VStack>;
    return <Popover key={key} label={`${labels[key]} 수정`} isModal={false} isOpen={active === key} onOpenChange={(open) => setActive((current) => open ? key : current === key ? null : current)} width={280} content={content}>
      {(trigger) => rect
        ? <Button {...trigger} label={`수정: ${labels[key]}`} variant="ghost" className="slot-hit" style={position(rect)}><VisuallyHidden>{`수정: ${labels[key]}`}</VisuallyHidden></Button>
        : <ActionButton {...trigger} label={labels[key]} size="sm" />}
    </Popover>;
  }
  // 히트 영역은 맞춤 결과 기준 — 맞춤으로 숨겨진 줄·로고도 원래 자리(로고는 빈 곳)에 남겨 고칠 수 있게 한다
  return <>
    {textSlots.map((slot) => editor(slot, layout.hits[slot]))}
    {layout.regions.logos.map((region) => editor(region.key, logoHitRect(layout, region)))}
    {layout.logoFallbacks.length > 0 && <HStack className="strip-logo-fallbacks" gap={1}>{layout.logoFallbacks.map((key) => editor(key, null))}</HStack>}
  </>;
}
