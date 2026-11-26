import type { FrameLayout, HiddenElement } from '@/lib/layout';
import type { StripParts, TextSlot } from '@/lib/slots';
import { fieldLabel, MAX_LINE_ITEMS, MAX_STRIP_LOGOS, stripDesignKey, type StripDesign, type StripField, type StripLine, type StripLogoSource, type StripPriority, type StripSeparator } from '@/lib/strip-design';

// 띠 디자인 편집 동작. 모두 새 객체를 돌려준다(원본은 그대로).

export const DEFAULT_ITEM_PRIORITY: StripPriority = 3;
export const LOGO_SOURCE_LABELS: Record<StripLogoSource, string> = { camera: '카메라', film: '필름', 'camera-first': '카메라 우선', 'film-first': '필름 우선' };
export const SEPARATOR_LABELS: Record<StripSeparator, string> = { ' · ': '가운뎃점 ( · )', ' / ': '슬래시 ( / )' };
export const LINE_POSITION_LABELS: Record<TextSlot, string> = { topLeft: '왼쪽 위', bottomLeft: '왼쪽 아래', topRight: '오른쪽 위', bottomRight: '오른쪽 아래' };

function withLine(design: StripDesign, slot: TextSlot, change: (line: StripLine) => StripLine): StripDesign {
  return { ...design, lines: { ...design.lines, [slot]: change(design.lines[slot]) } };
}
function move<T>(items: readonly T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** 복제 — 새 ID와 '… 복사본' 이름. 내장 디자인을 내 디자인으로 만드는 유일한 방법이다. */
export function duplicateStripDesign(design: StripDesign, id: string): StripDesign {
  return { ...design, id, name: `${design.name} 복사본`, lines: { ...design.lines }, logos: design.logos.map((logo) => ({ ...logo })) };
}
export function renameStripDesign(design: StripDesign, name: string): StripDesign { return { ...design, name }; }

export function addLineItem(design: StripDesign, slot: TextSlot, field: StripField): StripDesign {
  return withLine(design, slot, (line) => line.items.length >= MAX_LINE_ITEMS ? line : { ...line, items: [...line.items, { field, priority: DEFAULT_ITEM_PRIORITY }] });
}
export function removeLineItem(design: StripDesign, slot: TextSlot, index: number): StripDesign {
  return withLine(design, slot, (line) => ({ ...line, items: line.items.filter((_, i) => i !== index) }));
}
/** 같은 줄 안에서 앞(-1)·뒤(+1)로 */
export function moveLineItem(design: StripDesign, slot: TextSlot, index: number, delta: -1 | 1): StripDesign {
  return withLine(design, slot, (line) => ({ ...line, items: move(line.items, index, delta) }));
}
/** 다른 줄 끝으로 옮긴다. 대상 줄이 가득 찼으면 그대로. */
export function moveItemToLine(design: StripDesign, from: TextSlot, index: number, to: TextSlot): StripDesign {
  const item = design.lines[from].items[index];
  if (!item || from === to || design.lines[to].items.length >= MAX_LINE_ITEMS) return design;
  const removed = removeLineItem(design, from, index);
  return withLine(removed, to, (line) => ({ ...line, items: [...line.items, item] }));
}
export function setItemPriority(design: StripDesign, slot: TextSlot, index: number, priority: StripPriority): StripDesign {
  return withLine(design, slot, (line) => ({ ...line, items: line.items.map((item, i) => i === index ? { ...item, priority } : item) }));
}
export function setLineSeparator(design: StripDesign, slot: TextSlot, separator: StripSeparator): StripDesign {
  return withLine(design, slot, (line) => ({ ...line, separator }));
}

export function addLogo(design: StripDesign, source: StripLogoSource): StripDesign {
  return design.logos.length >= MAX_STRIP_LOGOS ? design : { ...design, logos: [...design.logos, { source, priority: DEFAULT_ITEM_PRIORITY }] };
}
/** 새로 추가하는 로고의 기본 출처 — 첫 로고의 반대쪽(카메라 계열이면 필름 우선, 필름 계열이면 카메라 우선). 없으면 카메라 우선. */
export function nextLogoSource(design: StripDesign): StripLogoSource {
  const first = design.logos[0]?.source;
  return first === 'camera' || first === 'camera-first' ? 'film-first' : 'camera-first';
}
export function removeLogo(design: StripDesign, index: number): StripDesign {
  return { ...design, logos: design.logos.filter((_, i) => i !== index) };
}
export function moveLogo(design: StripDesign, index: number, delta: -1 | 1): StripDesign {
  return { ...design, logos: move(design.logos, index, delta) };
}
export function setLogoSource(design: StripDesign, index: number, source: StripLogoSource): StripDesign {
  return { ...design, logos: design.logos.map((logo, i) => i === index ? { ...logo, source } : logo) };
}
export function setLogoPriority(design: StripDesign, index: number, priority: StripPriority): StripDesign {
  return { ...design, logos: design.logos.map((logo, i) => i === index ? { ...logo, priority } : logo) };
}

/** 저장본과 내용·이름이 다르면 미저장. 저장본이 없으면(복제 직후) 항상 미저장. */
export function isStripDesignDirty(draft: StripDesign | null, saved: StripDesign | null): boolean {
  if (!draft) return false;
  return !saved || stripDesignKey(draft) !== stripDesignKey(saved);
}

/**
 * 숨김 요소 이름 목록 — 같은 이름(같은 요소가 두 줄에 있을 때 등)은 한 번만.
 * parts를 주면 로고는 실제로 풀린 쪽(카메라 우선인데 필름 로고로 풀렸으면 '필름 로고')으로 부른다.
 */
export function hiddenElementLabels(elements: readonly HiddenElement[], design: StripDesign, parts?: StripParts): string[] {
  return [...new Set(elements.map((element) => hiddenElementLabel(element, design, parts)))];
}
/** 숨김 요소의 화면 이름 — '렌즈', '필름 로고'. */
export function hiddenElementLabel(element: HiddenElement, design: StripDesign, parts?: StripParts): string {
  if (element.kind === 'field') return fieldLabel(element.field);
  const side = parts?.logos.find((logo) => logo.key === element.key)?.side;
  if (side) return side === 'film' ? '필름 로고' : '카메라 로고';
  const source = design.logos[element.key === 'logo' ? 0 : 1]?.source;
  return source === 'film' || source === 'film-first' ? '필름 로고' : '카메라 로고';
}
function elementKey(element: HiddenElement): string {
  return element.kind === 'field' ? `field:${element.slot}:${element.field}` : `logo:${element.key}`;
}

export interface HideThreshold { element: HiddenElement; ratio: number }
/**
 * 요소마다 빠지기 시작하는 사진 비율(가로÷세로) — 넓은 쪽부터 촘촘히 훑어 처음 숨겨지는 비율.
 * 맞춤 계산은 layoutAt(같은 맞춤 함수)을 그대로 쓴다. 빠지는 순서(비율 큰 것부터)로 돌려준다.
 */
export function hideThresholds(layoutAt: (ratio: number) => FrameLayout, min = 0.5, max = 3, step = 0.01): HideThreshold[] {
  const found = new Map<string, HideThreshold>();
  const steps = Math.round((max - min) / step);
  for (let i = steps; i >= 0; i -= 1) {
    const ratio = Math.round((min + i * step) * 100) / 100;
    for (const element of layoutAt(ratio).hidden) {
      const key = elementKey(element);
      if (!found.has(key)) found.set(key, { element, ratio });
    }
  }
  return [...found.values()];
}

/** 확인 화면의 사진 크기 — 실제 사진에 가깝게 짧은 변 4000px(띠 높이 420) 기준. 그릴 때는 줄여서 그린다. */
export function previewPhotoSize(ratio: number): { width: number; height: number } {
  return ratio >= 1 ? { width: Math.round(4000 * ratio), height: 4000 } : { width: 4000, height: Math.round(4000 / ratio) };
}

/**
 * 편집 화면에서만 쓰는 칩 키(저장 형식에는 없음). 순서를 바꾸거나 줄을 옮겨도 같은 칩은 같은 키라 포커스가 유지된다.
 * 디자인이 바깥에서 바뀌면(다른 디자인 선택 등) 위치 기반 키로 다시 시작한다.
 */
export interface DesignKeys { lines: Record<TextSlot, string[]>; logos: string[] }
export type DesignEdit =
  | { kind: 'add'; slot: TextSlot } | { kind: 'remove'; slot: TextSlot; index: number } | { kind: 'move'; slot: TextSlot; index: number; delta: -1 | 1 }
  | { kind: 'toLine'; from: TextSlot; index: number; to: TextSlot } | { kind: 'addLogo' } | { kind: 'removeLogo'; index: number } | { kind: 'moveLogo'; index: number; delta: -1 | 1 };

export function positionKeys(design: StripDesign): DesignKeys {
  const lines = {} as Record<TextSlot, string[]>;
  for (const slot of Object.keys(design.lines) as TextSlot[]) lines[slot] = design.lines[slot].items.map((_, index) => `${slot}-${index}`);
  return { lines, logos: design.logos.map((_, index) => `logo-${index}`) };
}
/** 편집 동작을 키에도 똑같이 적용한다. 동작이 아무것도 바꾸지 않았으면(가득 참 등) 키도 그대로. */
export function editKeys(keys: DesignKeys, before: StripDesign, after: StripDesign, edit: DesignEdit, newKey: () => string): DesignKeys {
  const lines = { ...keys.lines };
  const logos = [...keys.logos];
  const length = (design: StripDesign, slot: TextSlot) => design.lines[slot].items.length;
  if (edit.kind === 'add' && length(after, edit.slot) > length(before, edit.slot)) lines[edit.slot] = [...lines[edit.slot], newKey()];
  else if (edit.kind === 'remove') lines[edit.slot] = lines[edit.slot].filter((_, index) => index !== edit.index);
  else if (edit.kind === 'move') lines[edit.slot] = move(lines[edit.slot], edit.index, edit.delta);
  else if (edit.kind === 'toLine' && length(after, edit.to) > length(before, edit.to)) {
    const key = lines[edit.from][edit.index];
    lines[edit.from] = lines[edit.from].filter((_, index) => index !== edit.index);
    lines[edit.to] = [...lines[edit.to], key];
  } else if (edit.kind === 'addLogo' && after.logos.length > before.logos.length) logos.push(newKey());
  else if (edit.kind === 'removeLogo') logos.splice(edit.index, 1);
  else if (edit.kind === 'moveLogo') return { lines, logos: move(logos, edit.index, edit.delta) };
  return { lines, logos };
}
