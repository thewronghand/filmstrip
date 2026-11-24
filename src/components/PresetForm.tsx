'use client';

import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { Banner } from '@astryxdesign/core/Banner';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Link } from '@astryxdesign/core/Link';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { isImeKeyEvent } from '@astryxdesign/core/utils';
import { VStack } from '@astryxdesign/core/VStack';
import { useRef, type FormEvent } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { FloatingField } from '@/components/FloatingField';
import { LogoThumbnail } from '@/components/LogoThumbnail';
import { clipboardImage, defaultLogoSearch, googleLogoSearchUrl, type LogoCandidate } from '@/lib/commons';
import type { StoredLogo } from '@/lib/models';

export type PresetKind = 'camera' | 'film';
export interface PresetDraft {
  key: string;
  kind: PresetKind;
  id?: string;
  brand: string;
  name: string;
  lens: string;
  /** 카메라 자동 노출과 띠에 쓸 스펙(카메라만) */
  autoExposure?: boolean;
  apertureSpec?: string;
  shutterSpec?: string;
  iso: number | null;
  logoId?: string;
  pendingLogo?: StoredLogo;
  searchTerm: string;
  searchEdited: boolean;
  dirty: boolean;
}

export function updateDraftBrand(draft: PresetDraft, brand: string): PresetDraft {
  return { ...draft, brand, searchTerm: draft.searchEdited ? draft.searchTerm : defaultLogoSearch(brand), dirty: true };
}

interface Props {
  draft: PresetDraft;
  selectedLogo?: StoredLogo;
  candidates: LogoCandidate[];
  appliedSearch: string | null;
  hasMore: boolean;
  error: string;
  working: boolean;
  isActive: boolean;
  /** 0005 미적용 DB면 false — 노출 입력을 숨긴다 */
  exposureAvailable?: boolean;
  onChange: (draft: PresetDraft) => void;
  onInputEdited: (key: string) => void;
  onSearch: () => void;
  onMore: () => void;
  onChooseLogo: (candidate: LogoCandidate) => void;
  onUploadLogo: (file: File) => void;
  onSave: (event: FormEvent<HTMLElement>) => void;
}

export function PresetForm({ draft, selectedLogo, candidates, appliedSearch, hasMore, error, working, isActive, exposureAvailable = true, onChange, onInputEdited, onSearch, onMore, onChooseLogo, onUploadLogo, onSave }: Props) {
  const logoInput = useRef<HTMLInputElement>(null);
  return <VStack as="form" id="preset-drawer-form" className="preset-drawer-form" onSubmit={onSave} onInputCapture={(event) => {
    if (!draft.dirty && event.target instanceof HTMLInputElement && event.target.getAttribute('role') === 'spinbutton') onInputEdited(draft.key);
  }}>
    <VStack role="status" aria-live="polite">{error && <Banner status="error" title={error} container="section" />}</VStack>
    <FormLayout className="preset-form-fields">
      <FloatingField hasValue={Boolean(draft.brand)}><TextInput size="lg" label="브랜드" aria-label="브랜드" isRequired hasAutoFocus isDisabled={working} value={draft.brand} placeholder={draft.kind === 'camera' ? '예: Kyocera' : '예: Kodak'} onChange={(brand) => onChange(updateDraftBrand(draft, brand))} /></FloatingField>
      <FloatingField hasValue={Boolean(draft.name)}><TextInput size="lg" label={draft.kind === 'camera' ? '기종' : '필름 이름'} aria-label={draft.kind === 'camera' ? '기종' : '필름 이름'} isRequired isDisabled={working} value={draft.name} placeholder={draft.kind === 'camera' ? '예: Samurai' : '예: Gold 200'} onChange={(name) => onChange({ ...draft, name, dirty: true })} /></FloatingField>
      {draft.kind === 'camera' ? <FloatingField hasValue={Boolean(draft.lens)}><TextInput size="lg" label="렌즈" aria-label="렌즈" isDisabled={working} value={draft.lens} placeholder="예: 25-75mm F3.5-4.3" onChange={(lens) => onChange({ ...draft, lens, dirty: true })} /></FloatingField> : <FloatingField hasValue={draft.iso !== null}><NumberInput size="lg" label="ISO" aria-label="ISO" isRequired isDisabled={working} value={draft.iso} hasClear isIntegerOnly min={1} max={1000000} placeholder="예: 200" onChange={(iso) => onChange({ ...draft, iso, dirty: true })} /></FloatingField>}
      {draft.kind === 'camera' && exposureAvailable && <>
        <CheckboxInput label="자동 노출" value={Boolean(draft.autoExposure)} isDisabled={working} onChange={(autoExposure) => onChange({ ...draft, autoExposure, dirty: true })} />
        {draft.autoExposure && <>
          <FloatingField hasValue={Boolean(draft.apertureSpec)}><TextInput size="lg" label="조리개 스펙" aria-label="조리개 스펙" isDisabled={working} value={draft.apertureSpec ?? ''} placeholder="예: F3.5" onChange={(apertureSpec) => onChange({ ...draft, apertureSpec, dirty: true })} /></FloatingField>
          <FloatingField hasValue={Boolean(draft.shutterSpec)}><TextInput size="lg" label="셔터 스펙" aria-label="셔터 스펙" isDisabled={working} value={draft.shutterSpec ?? ''} placeholder="예: 1/60–1/500s" onChange={(shutterSpec) => onChange({ ...draft, shutterSpec, dirty: true })} /></FloatingField>
        </>}
      </>}
    </FormLayout>
    <VStack className="logo-editor" role="group" tabIndex={0} aria-label="브랜드 로고 영역" onPaste={(event) => {
      if (!isActive || working) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input, textarea, [contenteditable="true"]'))) return;
      const image = clipboardImage(event.clipboardData.items);
      if (image) { event.preventDefault(); onUploadLogo(image); }
    }}>
      <Heading level={3}>브랜드 로고</Heading>
      <HStack className="logo-search">
        <FloatingField hasValue={Boolean(draft.searchTerm)}><TextInput size="lg" label="로고 검색어" aria-label="로고 검색어" isDisabled={working} value={draft.searchTerm} placeholder="검색어" onChange={(searchTerm) => onChange({ ...draft, searchTerm, searchEdited: true, dirty: true })} onKeyDown={(event) => { if (event.key === 'Enter' && !isImeKeyEvent(event.nativeEvent)) { event.preventDefault(); event.stopPropagation(); if (!working && draft.searchTerm.trim()) onSearch(); } }} /></FloatingField>
        <IconButton className="logo-search-button" label="로고 검색" tooltip="로고 검색" size="lg" icon={<Icon icon={MagnifyingGlassIcon} />} isDisabled={working || !draft.searchTerm.trim()} onClick={onSearch} />
      </HStack>
      <HStack className="logo-options"><Link href={googleLogoSearchUrl(draft.searchTerm, draft.brand)} target="_blank" rel="noopener noreferrer" isDisabled={working || !(draft.searchTerm.trim() || draft.brand.trim())} color="primary">구글에서 찾기</Link><ActionButton label="직접 올리기" size="sm" isDisabled={working} onClick={() => logoInput.current?.click()} /></HStack>
      <input type="file" aria-label="로고 이미지 선택" ref={logoInput} accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg" className="file-picker-control" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) onUploadLogo(file); }} />
      <Text as="p" type="supporting">로고 영역을 선택한 뒤 이미지를 붙여넣을 수 있습니다.</Text>
      {selectedLogo && <HStack className="selected-logo"><LogoThumbnail logo={selectedLogo} className="selected-logo-thumbnail" />{selectedLogo.sourceUrl && <Link href={selectedLogo.sourceUrl} isExternalLink newTabLabel="새 창" color="primary">출처 보기</Link>}<ActionButton label="로고 제거" variant="ghost" size="sm" isDisabled={working} onClick={() => onChange({ ...draft, logoId: undefined, pendingLogo: undefined, dirty: true })} /></HStack>}
      {appliedSearch !== null && <Text as="p" type="supporting">‘{appliedSearch}’ 결과 {candidates.length}개</Text>}
      {appliedSearch !== null && candidates.length === 0 && <Text as="p" type="supporting">검색 결과가 없습니다.</Text>}
      {candidates.length > 0 && <>
        <Text as="p" type="supporting" className="logo-help">사용 전 출처에서 이용 조건을 확인하세요.</Text>
        <ScrollableArea label="로고 검색 결과" className="logo-results"><Grid className="logo-grid">{candidates.map((candidate) => <VStack className="logo-candidate" key={candidate.sourceUrl}><Thumbnail src={candidate.thumbUrl} alt="" label={`${candidate.title} 선택`} className="logo-thumbnail logo-candidate-thumbnail" isDisabled={working} onClick={() => onChooseLogo(candidate)} /><Link href={candidate.sourceUrl} isExternalLink newTabLabel="새 창" color="primary">출처</Link></VStack>)}</Grid></ScrollableArea>
      </>}
      {hasMore && <ActionButton label="더 보기" isDisabled={working} onClick={onMore} />}
    </VStack>
  </VStack>;
}
