import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PRIORITY_HINT, StripDesignEditor } from '@/components/StripDesignEditor';
import { hiddenLineHint, StripEditor } from '@/components/StripEditor';
import { PresetsDialog, restoreDescription } from '@/components/PresetsDialog';
import { availableChoice, hiddenSummary, isQuickRatio, QUICK_RATIOS, StripDesignPreview, thresholdSummary } from '@/components/StripDesignPreview';
import { duplicateSelection, selectDesign, selectionDirty, StripDesignsPanel } from '@/components/StripDesignsPanel';
import { calculateLayout, type MeasureText } from '@/lib/layout';
import { deriveSlots, refreshStripDesign } from '@/lib/slots';
import { BUILTIN_STRIP_DESIGNS, type StripDesign } from '@/lib/strip-design';
import { addLineItem, addLogo, editKeys, hiddenElementLabels, moveItemToLine as moveToLine, nextLogoSource, positionKeys, duplicateStripDesign, hideThresholds, moveItemToLine, moveLineItem, previewPhotoSize, removeLineItem, setItemPriority } from '@/lib/strip-design-edit';

const classic = BUILTIN_STRIP_DESIGNS.classic;
const panel = (available: boolean, designs: StripDesign[] = []) => renderToStaticMarkup(<StripDesignsPanel designs={designs} available={available} cameras={[]} films={[]} logos={[]} onDesignsChange={() => {}} onDesignSaved={() => {}} onDirtyChange={() => {}} />);
// 버튼 하나의 HTML(aria-label로 찾는다)
function button(html: string, label: string): string {
  const match = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html);
  if (!match) throw new Error(`${label} 버튼이 없습니다.`);
  return match[0];
}

describe('strip design editing', () => {
  it('duplicates a built-in design as a new unsaved design of mine', () => {
    const copy = duplicateStripDesign(classic, 'new-id');
    expect(copy).toMatchObject({ id: 'new-id', name: '기본 복사본', lines: classic.lines, logos: classic.logos });
    const selection = duplicateSelection(classic, 'new-id');
    expect(selection.saved).toBeNull();
    expect(selectionDirty(selection)).toBe(true);
    // 내장 디자인을 보는 것만으로는 미저장이 아니다
    expect(selectionDirty(selectDesign(classic))).toBe(false);
  });
  it('changes a priority without touching the original and marks the draft dirty', () => {
    const mine = duplicateStripDesign(classic, 'mine');
    const changed = setItemPriority(mine, 'bottomRight', 0, 1);
    expect(changed.lines.bottomRight.items[0]).toEqual({ field: 'lens', priority: 1 });
    expect(mine.lines.bottomRight.items[0].priority).toBe(4);
    expect(selectionDirty({ shown: changed, saved: mine })).toBe(true);
    expect(selectionDirty({ shown: setItemPriority(changed, 'bottomRight', 0, 4), saved: mine })).toBe(false);
  });
  it('adds, removes, reorders, and moves elements between lines', () => {
    let design = addLineItem(classic, 'topLeft', 'iso');
    expect(design.lines.topLeft.items.map((item) => item.field)).toEqual(['settings', 'iso']);
    design = moveLineItem(design, 'topLeft', 1, -1);
    expect(design.lines.topLeft.items.map((item) => item.field)).toEqual(['iso', 'settings']);
    expect(moveLineItem(design, 'topLeft', 0, -1)).toEqual(design);
    design = moveItemToLine(design, 'topLeft', 0, 'bottomRight');
    expect(design.lines.topLeft.items.map((item) => item.field)).toEqual(['settings']);
    expect(design.lines.bottomRight.items.map((item) => item.field)).toEqual(['lens', 'film', 'iso']);
    design = removeLineItem(design, 'bottomRight', 0);
    expect(design.lines.bottomRight.items.map((item) => item.field)).toEqual(['film', 'iso']);
    const two = addLogo(design, 'film');
    expect(addLogo(two, 'camera').logos).toHaveLength(2);
  });
  it('finds the ratio at which each element starts to hide with the same fit function', () => {
    const slots = deriveSlots({ date: '2026-11-16', iso: '100', aperture: '5.6', shutter: '1/500', photographer: 'thewronghand', camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3' } });
    const measure: MeasureText = (text) => text.length * 0.24;
    const thresholds = hideThresholds((ratio) => { const size = previewPhotoSize(ratio); return calculateLayout(size.width, size.height, slots, measure); });
    expect(thresholds.length).toBeGreaterThan(0);
    for (const { element, ratio } of thresholds) {
      const at = (value: number) => { const size = previewPhotoSize(value); return calculateLayout(size.width, size.height, slots, measure).hidden; };
      expect(at(ratio)).toContainEqual(element);
      expect(at(ratio + 0.01)).not.toContainEqual(element);
    }
    expect(thresholdSummary(thresholds, classic)).toMatch(/≤ \d\.\d\d/);
  });
  it('describes hidden elements and overflow under the strip', () => {
    expect(hiddenSummary({ hidden: [], overflow: false }, classic)).toEqual([]);
    // 같은 요소가 두 줄에 있어 둘 다 빠져도 이름은 한 번만
    const twice = [{ kind: 'field', slot: 'topLeft', field: 'film' }, { kind: 'field', slot: 'bottomRight', field: 'film' }] as const;
    expect(hiddenSummary({ hidden: [...twice], overflow: false }, classic)).toEqual(['숨김: 필름']);
    expect(thresholdSummary([{ element: twice[0], ratio: 1.2 }, { element: twice[1], ratio: 0.9 }], classic)).toBe('필름 ≤ 1.20');
    expect(hiddenSummary({ hidden: [{ kind: 'field', slot: 'bottomRight', field: 'lens' }, { kind: 'logo', key: 'logo' }], overflow: true }, { ...classic, logos: [{ source: 'film', priority: 2 }] })).toEqual(['숨김: 렌즈, 필름 로고', '넘침']);
  });
  it('refreshes the editor snapshot only when the saved design is the one in use, keeping manual lines', () => {
    const mine = duplicateStripDesign(classic, 'mine');
    const edited = { ...mine, logos: [] };
    const overrides = { design: mine, designId: 'mine', topLeft: '직접', logo: { kind: 'none' as const } };
    expect(refreshStripDesign(overrides, edited)).toEqual({ design: edited, designId: 'mine', topLeft: '직접' });
    expect(refreshStripDesign(overrides, { ...edited, id: 'other' })).toBe(overrides);
    expect(refreshStripDesign(overrides, mine)).toBe(overrides);
  });
});

describe('strip designs panel', () => {
  it('shows only built-in designs and blocks duplicating before migration 0006', () => {
    const html = panel(false);
    expect(html).toContain('DB 업데이트 전이라 내장 디자인만 쓸 수 있습니다.');
    for (const name of ['기본', '필름 중심', '카메라 중심', '촬영자 강조']) expect(button(html, `복제: ${name}`)).toContain('aria-disabled="true"');
    expect(html).not.toContain('aria-label="삭제:');
    expect(html).not.toContain('디자인 저장');
  });
  it('lets me duplicate built-ins and delete my designs when the table exists', () => {
    const html = panel(true, [{ ...classic, id: 'mine', name: '내 디자인' }]);
    expect(html).not.toContain('DB 업데이트 전');
    expect(button(html, '복제: 기본')).not.toContain('aria-disabled="true"');
    expect(button(html, '삭제: 내 디자인')).not.toContain('aria-disabled="true"');
    expect(html).not.toContain('aria-label="삭제: 기본"');
  });
  it('shows built-in designs as a read-only summary with a prominent duplicate button', () => {
    const html = renderToStaticMarkup(<StripDesignEditor design={classic} isBuiltin readOnly={false} onChange={() => {}} />);
    expect(html).toContain('촬영자(2) · 촬영 날짜(3)');
    expect(html).toContain(PRIORITY_HINT);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('디자인 이름');
    const panelHtml = panel(true);
    expect(button(panelHtml, '복제해서 편집')).not.toContain('aria-disabled="true"');
    expect(button(panel(false), '복제해서 편집')).toContain('aria-disabled="true"');
    // 편집 가능한 디자인은 안내 문구와 함께 컨트롤이 있다
    const editable = renderToStaticMarkup(<StripDesignEditor design={{ ...classic, id: 'mine' }} readOnly={false} onChange={() => {}} />);
    expect(editable).toContain(PRIORITY_HINT);
    expect(button(editable, '로고 추가')).not.toContain('aria-disabled="true"');
  });
  it('marks the selected design for screen readers', () => {
    expect(button(panel(true), '기본')).toContain('aria-current="true"');
    expect(button(panel(true), '필름 중심')).not.toContain('aria-current');
  });
  it('marks the quick ratio button that matches the current ratio as pressed', () => {
    const html = renderToStaticMarkup(<StripDesignPreview design={classic} cameras={[]} films={[]} logos={[]} />);
    // 처음 비율은 가로 3:2
    expect(button(html, '가로 3:2')).toContain('aria-pressed="true"');
    expect(button(html, '정사각')).toContain('aria-pressed="false"');
    expect(QUICK_RATIOS.filter((item) => isQuickRatio(item.ratio, 1.5)).map((item) => item.label)).toEqual(['가로 3:2']);
  });
  it('falls back to the first preset when the chosen test preset disappears', () => {
    const items = [{ id: 'a' }, { id: 'b' }];
    expect(availableChoice('b', items)).toBe('b');
    expect(availableChoice('gone', items)).toBe('a');
    expect(availableChoice('gone', [])).toBe('none');
    expect(availableChoice('none', items)).toBe('none');
  });
  it('mentions replacing strip designs in the restore confirmation only when the backup has them', () => {
    const data = { cameras: [], films: [], logos: [] };
    expect(restoreDescription(data)).not.toContain('띠 디자인');
    expect(restoreDescription({ ...data, designs: [{ ...classic, id: 'a' }, { ...classic, id: 'b' }] })).toContain('내 띠 디자인도 백업의 2개로 교체');
    expect(typeof PresetsDialog).toBe('function');
  });
});

describe('r5 editor details', () => {
  it('adds the second logo from the other side of the first one', () => {
    expect(nextLogoSource({ ...classic, logos: [] })).toBe('camera-first');
    expect(nextLogoSource(classic)).toBe('film-first');
    expect(nextLogoSource({ ...classic, logos: [{ source: 'film', priority: 2 }] })).toBe('camera-first');
    expect(addLogo(classic, nextLogoSource(classic)).logos.map((logo) => logo.source)).toEqual(['camera-first', 'film-first']);
  });
  it('keeps chip keys attached to the same chip when moving or reordering', () => {
    const design = addLineItem(classic, 'topLeft', 'iso');
    let id = 0;
    const next = () => `chip-${++id}`;
    let keys = positionKeys(classic);
    keys = editKeys(keys, classic, design, { kind: 'add', slot: 'topLeft' }, next);
    expect(keys.lines.topLeft).toEqual(['topLeft-0', 'chip-1']);
    const moved = moveLineItem(design, 'topLeft', 1, -1);
    keys = editKeys(keys, design, moved, { kind: 'move', slot: 'topLeft', index: 1, delta: -1 }, next);
    expect(keys.lines.topLeft).toEqual(['chip-1', 'topLeft-0']);
    const other = moveToLine(moved, 'topLeft', 0, 'bottomRight');
    keys = editKeys(keys, moved, other, { kind: 'toLine', from: 'topLeft', index: 0, to: 'bottomRight' }, next);
    expect(keys.lines.topLeft).toEqual(['topLeft-0']);
    expect(keys.lines.bottomRight).toEqual(['bottomRight-0', 'bottomRight-1', 'chip-1']);
    // 가득 찬 줄로는 옮겨지지 않으니 키도 그대로
    const full = { ...other, lines: { ...other.lines, bottomLeft: { items: Array.from({ length: 7 }, () => ({ field: 'date' as const, priority: 3 as const })), separator: ' · ' as const } } };
    expect(editKeys(keys, full, moveToLine(full, 'topLeft', 0, 'bottomLeft'), { kind: 'toLine', from: 'topLeft', index: 0, to: 'bottomLeft' }, next).lines.topLeft).toEqual(['topLeft-0']);
  });
  it('names a hidden camera-first logo by the side it resolved to', () => {
    const slots = deriveSlots({ date: '', iso: '', aperture: '', shutter: '', photographer: '', film: { id: 'f', brand: 'Kodak', name: 'Gold', iso: 200 } }, { design: classic });
    expect(hiddenElementLabels([{ kind: 'logo', key: 'logo' }], classic, slots.parts)).toEqual(['필름 로고']);
    expect(hiddenElementLabels([{ kind: 'logo', key: 'logo' }], classic)).toEqual(['카메라 로고']);
  });
  it('tells which elements are hidden in a line popover and offers a logo button when there is no room', () => {
    const slots = deriveSlots({ date: '2026-11-16', iso: '100', aperture: '5.6', shutter: '1/500', photographer: 'thewronghand', camera: { id: 'c', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm' } }, { design: classic });
    const layout = { ...calculateLayout(6000, 4000, slots), hidden: [{ kind: 'field' as const, slot: 'bottomLeft' as const, field: 'date' as const }], logoFallbacks: ['logo' as const] };
    const html = renderToStaticMarkup(<StripEditor layout={{ ...layout, regions: { ...layout.regions, logos: [] } }} slots={slots} overrides={{ design: classic }} hasCameraLogo={false} hasFilmLogo={false} onText={() => {}} onLogo={() => {}} onReset={() => {}} />);
    // 띠 아래 '로고' 버튼(보이는 글자)
    expect(button(html, '로고')).toBeTruthy();
    expect(html).not.toContain('aria-label="수정: 로고"');
    expect(hiddenLineHint(layout, 'bottomLeft')).toBe('좁아서 숨김: 촬영 날짜');
    expect(hiddenLineHint(layout, 'topLeft')).toBe('');
  });
});

