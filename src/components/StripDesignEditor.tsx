'use client';

import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ActionButton } from '@/components/ActionButton';
import { useRef, useState } from 'react';
import type { TextSlot } from '@/lib/slots';
import { fieldLabel, MAX_LINE_ITEMS, MAX_STRIP_LOGOS, STRIP_FIELDS, STRIP_LOGO_SOURCES, STRIP_SEPARATORS, TEXT_SLOTS, type StripDesign, type StripPriority } from '@/lib/strip-design';
import { addLineItem, addLogo, editKeys, nextLogoSource, positionKeys, type DesignEdit, type DesignKeys, LINE_POSITION_LABELS, LOGO_SOURCE_LABELS, moveItemToLine, moveLineItem, moveLogo, removeLineItem, removeLogo, renameStripDesign, SEPARATOR_LABELS, setItemPriority, setLineSeparator, setLogoPriority, setLogoSource } from '@/lib/strip-design-edit';

const PRIORITIES: StripPriority[] = [1, 2, 3, 4, 5];
const priorityOptions = PRIORITIES.map((value) => ({ value: String(value), label: `우선순위 ${value}` }));
function parsePriority(value: string): StripPriority {
  const found = PRIORITIES.find((priority) => String(priority) === value);
  return found ?? 3;
}

/** 우선순위 안내 — 맞춤 규칙(빼도 폭이 줄지 않는 요소는 건너뜀)에 맞춘 짧은 문구 */
export const PRIORITY_HINT = '공간이 모자라면 숫자가 큰 요소부터 빠짐 · 1이 가장 오래 남음';

interface Props {
  design: StripDesign;
  /** 내장 디자인 — 편집 컨트롤 없이 구성만 글로 보여 준다 */
  isBuiltin?: boolean;
  /** 저장 중 등 잠시 막을 때 */
  readOnly: boolean;
  onChange: (design: StripDesign) => void;
}

/** 띠 디자인 편집 — 4줄 + 로고 구역. 드래그 없이 버튼·선택 상자로만. */
export function StripDesignEditor({ design, isBuiltin = false, readOnly, onChange }: Props) {
  // 칩 키는 편집 중에만 쓴다. 이 편집기가 만든 디자인이면 그 키를, 바깥에서 바뀐 디자인이면 위치 기반 키를 쓴다
  const [tracked, setTracked] = useState<{ design: StripDesign; keys: DesignKeys } | null>(null);
  const counter = useRef(0);
  if (isBuiltin) return <StripDesignSummary design={design} />;
  const keys = tracked?.design === design ? tracked.keys : positionKeys(design);
  function apply(next: StripDesign, edit?: DesignEdit) {
    setTracked({ design: next, keys: edit ? editKeys(keys, design, next, edit, () => `chip-${++counter.current}`) : keys });
    onChange(next);
  }
  function line(slot: TextSlot) {
    const { items, separator } = design.lines[slot];
    const position = LINE_POSITION_LABELS[slot];
    return <VStack key={slot} as="section" className="design-line" aria-label={`${position} 줄`} gap={2}>
      <HStack className="design-line-heading" gap={2}>
        <Text as="p" weight="semibold">{position}</Text>
        <Selector size="lg" label={`${position} 구분자`} isLabelHidden width={190} value={separator} isDisabled={readOnly} options={STRIP_SEPARATORS.map((value) => ({ value, label: SEPARATOR_LABELS[value] }))} onChange={(value) => { const next = STRIP_SEPARATORS.find((item) => item === value); if (next) apply(setLineSeparator(design, slot, next)); }} />
      </HStack>
      {items.map((item, index) => {
        const name = `${position} ${index + 1}번 ${fieldLabel(item.field)}`;
        // 칩 하나 = 테두리 묶음. 1행 이름·우선순위, 2행 순서·줄 옮기기·빼기
        return <VStack key={keys.lines[slot][index] ?? `${slot}-${index}`} className="design-chip" gap={1}>
          <HStack className="design-chip-row" gap={2}>
            <Text as="span" weight="medium" className="design-chip-name">{fieldLabel(item.field)}</Text>
            <Selector size="lg" label={`${name} 우선순위`} isLabelHidden width={168} value={String(item.priority)} isDisabled={readOnly} options={priorityOptions} onChange={(value) => apply(setItemPriority(design, slot, index, parsePriority(value)))} />
          </HStack>
          <HStack className="design-chip-row" gap={1}>
            <IconButton label={`${name} 앞으로`} tooltip="앞으로" size="sm" variant="ghost" isDisabled={readOnly || index === 0} icon={<Icon icon={ChevronLeftIcon} />} onClick={() => apply(moveLineItem(design, slot, index, -1), { kind: 'move', slot, index, delta: -1 })} />
            <IconButton label={`${name} 뒤로`} tooltip="뒤로" size="sm" variant="ghost" isDisabled={readOnly || index === items.length - 1} icon={<Icon icon={ChevronRightIcon} />} onClick={() => apply(moveLineItem(design, slot, index, 1), { kind: 'move', slot, index, delta: 1 })} />
            <Selector size="lg" label={`${name} 다른 줄로`} isLabelHidden width={168} placeholder="줄 옮기기" value="" isDisabled={readOnly} options={TEXT_SLOTS.filter((target) => target !== slot).map((target) => ({ value: target, label: LINE_POSITION_LABELS[target], disabled: design.lines[target].items.length >= MAX_LINE_ITEMS }))} onChange={(value) => { const target = TEXT_SLOTS.find((candidate) => candidate === value); if (target) apply(moveItemToLine(design, slot, index, target), { kind: 'toLine', from: slot, index, to: target }); }} />
            <IconButton label={`${name} 빼기`} tooltip="빼기" size="sm" variant="ghost" isDisabled={readOnly} icon={<Icon icon={XMarkIcon} />} onClick={() => apply(removeLineItem(design, slot, index), { kind: 'remove', slot, index })} />
          </HStack>
        </VStack>;
      })}
      <Selector size="lg" label={`${position} 요소 추가`} isLabelHidden width={190} placeholder="요소 추가" value="" isDisabled={readOnly || items.length >= MAX_LINE_ITEMS} options={STRIP_FIELDS.map((value) => ({ value, label: fieldLabel(value) }))} onChange={(value) => { const field = STRIP_FIELDS.find((candidate) => candidate === value); if (field) apply(addLineItem(design, slot, field), { kind: 'add', slot }); }} />
    </VStack>;
  }
  return <VStack className="design-editor" gap={4}>
    <TextInput size="lg" label="디자인 이름" value={design.name} isDisabled={readOnly} onChange={(value) => apply(renameStripDesign(design, value))} />
    <Text as="p" type="supporting">{PRIORITY_HINT}</Text>
    <div className="design-lines">{TEXT_SLOTS.map(line)}</div>
    <VStack as="section" className="design-line" aria-label="로고" gap={2}>
      <Text as="p" weight="semibold">로고</Text>
      {design.logos.map((logo, index) => {
        const name = `로고 ${index + 1}`;
        return <VStack key={keys.logos[index] ?? `logo-${index}`} className="design-chip" gap={1}>
          <HStack className="design-chip-row" gap={2}>
            <Selector size="lg" label={`${name} 출처`} isLabelHidden width={168} value={logo.source} isDisabled={readOnly} options={STRIP_LOGO_SOURCES.map((value) => ({ value, label: LOGO_SOURCE_LABELS[value] }))} onChange={(value) => { const source = STRIP_LOGO_SOURCES.find((candidate) => candidate === value); if (source) apply(setLogoSource(design, index, source)); }} />
            <Selector size="lg" label={`${name} 우선순위`} isLabelHidden width={168} value={String(logo.priority)} isDisabled={readOnly} options={priorityOptions} onChange={(value) => apply(setLogoPriority(design, index, parsePriority(value)))} />
          </HStack>
          <HStack className="design-chip-row" gap={1}>
            <IconButton label={`${name} 앞으로`} tooltip="앞으로" size="sm" variant="ghost" isDisabled={readOnly || index === 0} icon={<Icon icon={ChevronLeftIcon} />} onClick={() => apply(moveLogo(design, index, -1), { kind: 'moveLogo', index, delta: -1 })} />
            <IconButton label={`${name} 뒤로`} tooltip="뒤로" size="sm" variant="ghost" isDisabled={readOnly || index === design.logos.length - 1} icon={<Icon icon={ChevronRightIcon} />} onClick={() => apply(moveLogo(design, index, 1), { kind: 'moveLogo', index, delta: 1 })} />
            <IconButton label={`${name} 빼기`} tooltip="빼기" size="sm" variant="ghost" isDisabled={readOnly} icon={<Icon icon={XMarkIcon} />} onClick={() => apply(removeLogo(design, index), { kind: 'removeLogo', index })} />
          </HStack>
        </VStack>;
      })}
      <HStack><ActionButton label="로고 추가" size="sm" icon={<Icon icon={PlusIcon} />} isDisabled={readOnly || design.logos.length >= MAX_STRIP_LOGOS} onClick={() => apply(addLogo(design, nextLogoSource(design)), { kind: 'addLogo' })} /></HStack>
    </VStack>
  </VStack>;
}

/** 읽기 전용 구성 — 줄마다 '요소(우선순위)'를 구분자로 잇는다. */
function StripDesignSummary({ design }: { design: StripDesign }) {
  const items = (slot: TextSlot) => {
    const { items: list, separator } = design.lines[slot];
    return list.length ? list.map((item) => `${fieldLabel(item.field)}(${item.priority})`).join(separator) : '없음';
  };
  const logos = design.logos.length ? design.logos.map((logo) => `${LOGO_SOURCE_LABELS[logo.source]}(${logo.priority})`).join(' | ') : '없음';
  return <VStack className="design-editor design-summary" gap={2}>
    {TEXT_SLOTS.map((slot) => <Text key={slot} as="p"><Text weight="semibold">{LINE_POSITION_LABELS[slot]}</Text>{` ${items(slot)}`}</Text>)}
    <Text as="p"><Text weight="semibold">로고</Text>{` ${logos}`}</Text>
    <Text as="p" type="supporting">{`괄호는 우선순위 · ${PRIORITY_HINT}`}</Text>
  </VStack>;
}
