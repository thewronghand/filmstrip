'use client';

import { DocumentDuplicateIcon, TrashIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { StripDesignEditor } from '@/components/StripDesignEditor';
import { StripDesignPreview } from '@/components/StripDesignPreview';
import { describeError } from '@/lib/errors';
import type { Camera, Film, StoredLogo } from '@/lib/models';
import type { ProfileMode } from '@/lib/profile';
import { builtinStripDesigns, defaultStripDesign, isBuiltinDesignId, type StripDesign } from '@/lib/strip-design';
import { duplicateStripDesign, isStripDesignDirty } from '@/lib/strip-design-edit';
import { deleteStripDesign, readStripDesigns, saveStripDesign } from '@/lib/strip-designs-repo';

interface Props {
  designs: StripDesign[];
  /** 확인 화면의 촬영자 이름 처음 값(프로필 기본값) */
  photographer?: string;
  /** 프로필 필름/디지털 — 내장 목록·처음 고른 디자인·확인 화면 테스트 값이 달라진다 */
  mode?: ProfileMode;
  /** 0006 테이블이 있는지 — 없으면 내장만 보이고 복제·저장을 막는다 */
  available: boolean;
  cameras: Camera[];
  films: Film[];
  logos: StoredLogo[];
  onDesignsChange: (designs: StripDesign[]) => void;
  /** 저장한 디자인 — 편집기가 같은 디자인을 쓰고 있으면 스냅숏을 갱신한다 */
  onDesignSaved: (design: StripDesign) => void;
  onDirtyChange: (dirty: boolean) => void;
}

/** 편집 상태 — shown은 화면의 디자인(내 디자인이면 편집 중 사본), saved는 저장본(복제 직후는 null). */
export interface DesignSelection { shown: StripDesign; saved: StripDesign | null }
export function selectDesign(design: StripDesign): DesignSelection { return { shown: design, saved: design }; }
export function duplicateSelection(design: StripDesign, id: string): DesignSelection { return { shown: duplicateStripDesign(design, id), saved: null }; }
export function selectionDirty(selection: DesignSelection): boolean {
  return !isBuiltinDesignId(selection.shown.id) && isStripDesignDirty(selection.shown, selection.saved);
}

export function StripDesignsPanel({ designs, available, cameras, films, logos, onDesignsChange, onDesignSaved, onDirtyChange, photographer = '', mode = 'film' }: Props) {
  const fallback = defaultStripDesign(mode);
  const [selection, setSelection] = useState<DesignSelection>(() => selectDesign(fallback));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StripDesign | null>(null);
  const toast = useToast();
  const { shown, saved } = selection;
  const readOnly = isBuiltinDesignId(shown.id);
  const dirty = selectionDirty(selection);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const blocked = working || dirty;

  async function refresh() { onDesignsChange(await readStripDesigns()); }
  async function save() {
    if (!available || readOnly || working) return;
    if (!shown.name.trim()) { setError('디자인 이름을 입력해 주세요.'); return; }
    setWorking(true); setError('');
    try {
      const index = designs.findIndex((item) => item.id === shown.id);
      await saveStripDesign(shown, index >= 0 ? index : designs.length);
      setSelection(selectDesign(shown));
      onDesignSaved(shown);
      try { await refresh(); } catch { /* 저장은 끝났다 — 목록은 다음에 다시 읽는다 */ }
      toast({ body: '띠 디자인을 저장했습니다.', uniqueID: 'strip-design-save' });
    } catch (failure) { setError(describeError(failure)); }
    finally { setWorking(false); }
  }
  async function remove(target: StripDesign) {
    setWorking(true); setError('');
    try {
      await deleteStripDesign(target.id);
      if (shown.id === target.id) setSelection(selectDesign(fallback));
      await refresh();
      toast({ body: '띠 디자인을 삭제했습니다.', uniqueID: 'strip-design-delete' });
    } catch (failure) { setError(describeError(failure)); }
    finally { setWorking(false); setDeleteTarget(null); }
  }
  function cancel() { setSelection(saved ? selectDesign(saved) : selectDesign(fallback)); setError(''); }
  function item(design: StripDesign) {
    const builtin = isBuiltinDesignId(design.id);
    const current = design.id === shown.id;
    return <HStack as="li" key={design.id} className="design-item" gap={1}>
      <ActionButton label={design.name || '이름 없는 디자인'} variant={current ? 'primary' : 'ghost'} size="sm" aria-current={current ? 'true' : undefined} isDisabled={blocked && !current} onClick={() => { if (!current) setSelection(selectDesign(design)); }} />
      <HStack className="item-actions">
        <IconButton label={`복제: ${design.name}`} tooltip="복제" variant="ghost" size="sm" isDisabled={!available || blocked} icon={<Icon icon={DocumentDuplicateIcon} />} onClick={() => setSelection(duplicateSelection(design, crypto.randomUUID()))} />
        {!builtin && <IconButton label={`삭제: ${design.name}`} tooltip="삭제" variant="ghost" size="sm" isDisabled={!available || blocked} icon={<Icon icon={TrashIcon} />} onClick={() => setDeleteTarget(design)} />}
      </HStack>
    </HStack>;
  }
  const unsavedNew = !saved && !readOnly;
  return <div className="design-panel">
    <VStack className="design-list" gap={2}>
      {!available && <Text as="p" type="supporting">DB 업데이트 전이라 내장 디자인만 쓸 수 있습니다.</Text>}
      <ul className="design-items">
        {builtinStripDesigns(mode).map(item)}
        {designs.map(item)}
        {unsavedNew && <HStack as="li" className="design-item"><Text as="span" weight="semibold">{`${shown.name || '이름 없는 디자인'} (저장 안 됨)`}</Text></HStack>}
      </ul>
    </VStack>
    <VStack className="design-workspace" gap={4}>
      {/* 칩을 바꾸면 바로 결과가 보이게 미리보기를 위에 고정한다 */}
      <div className="design-preview-sticky"><StripDesignPreview design={shown} cameras={cameras} films={films} logos={logos} photographer={photographer} mode={mode} /></div>
      <VStack role="status" aria-live="polite">{error && <Banner status="error" title={error} container="section" />}</VStack>
      {readOnly && <HStack className="design-readonly" gap={2}><Text as="p" type="supporting">내장 디자인은 읽기 전용입니다.</Text><ActionButton label="복제해서 편집" variant="primary" size="sm" isDisabled={!available || blocked} onClick={() => setSelection(duplicateSelection(shown, crypto.randomUUID()))} /></HStack>}
      <StripDesignEditor design={shown} isBuiltin={readOnly} readOnly={working} onChange={(next) => setSelection((current) => ({ ...current, shown: next }))} />
      {!readOnly && <HStack className="form-actions"><ActionButton label="취소" variant="ghost" isDisabled={working || !dirty} onClick={cancel} /><ActionButton label={working ? '저장 중...' : '디자인 저장'} variant="primary" isDisabled={!available || working || !dirty} onClick={() => { void save(); }} /></HStack>}
    </VStack>
    <AlertDialog isOpen={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !working) setDeleteTarget(null); }} title="띠 디자인 삭제" description={`${deleteTarget?.name ?? ''} 디자인을 삭제합니다. 이미 저장한 사진의 띠는 바뀌지 않습니다.`} actionLabel="삭제" cancelLabel="취소" isActionLoading={working} onAction={() => { if (deleteTarget) void remove(deleteTarget); }} />
  </div>;
}
