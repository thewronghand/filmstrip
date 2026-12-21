'use client';

import { ArrowUpTrayIcon, PencilSquareIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { LogoThumbnail } from '@/components/LogoThumbnail';
import { describeError } from '@/lib/errors';
import { PresetForm, type PresetDraft, type PresetKind } from '@/components/PresetForm';
import { StripDesignsPanel } from '@/components/StripDesignsPanel';
import { parseBackup } from '@/lib/backup';
import { defaultLogoSearch, downloadLogo, emptyLogoSearch, prepareUploadedLogo, searchLogos, updateLogoSearch, type LogoCandidate } from '@/lib/commons';
import type { Camera, Film, PresetData, StoredLogo } from '@/lib/models';
import type { ProfileMode } from '@/lib/profile';
import type { StripDesign } from '@/lib/strip-design';
import { stripDesignsAvailable } from '@/lib/strip-designs-repo';
import { cameraExposureAvailable, deletePreset, readPresets, replacePresets, savePreset, type RestoreProgress } from '@/lib/presets-repo';

interface DeleteTarget { kind: PresetKind; id: string }
/** 사진 EXIF 카메라로 새 카메라 프리셋을 열 때 채울 값 */
export interface CameraPrefill { brand: string; model: string; lens: string }
interface Props {
  isOpen: boolean; onOpenChange: (open: boolean) => void; data: PresetData; loading: boolean; onDataChange: (data: PresetData) => void;
  /** 내 띠 디자인과 그 변경·저장 알림 */
  designs: StripDesign[]; onDesignsChange: (designs: StripDesign[]) => void; onDesignSaved: (design: StripDesign) => void;
  /** 띠 디자인 확인 화면의 촬영자 이름 처음 값(프로필 기본값) */
  photographer?: string;
  /** 처음 마운트될 때 이 값으로 카메라 추가 양식을 연다(편집기 '이 카메라로 프리셋 만들기') */
  cameraPrefill?: CameraPrefill | null;
  /** 프로필 필름/디지털 — digital이면 필름 목록을 숨긴다(필름 프리셋 데이터는 그대로 둔다) */
  mode?: ProfileMode;
}
type PresetTab = 'presets' | 'designs';

function newDraft(kind: PresetKind, preset?: Camera | Film, prefill?: CameraPrefill): PresetDraft {
  const brand = preset?.brand ?? prefill?.brand ?? '';
  return {
    key: `${kind}:${preset?.id ?? 'new'}`, kind, id: preset?.id, brand,
    name: preset ? ('model' in preset ? preset.model : preset.name) : prefill?.model ?? '',
    lens: preset && 'lens' in preset ? preset.lens : prefill?.lens ?? '',
    ...(preset && 'model' in preset ? { autoExposure: preset.autoExposure === true, apertureSpec: preset.apertureSpec ?? '', shutterSpec: preset.shutterSpec ?? '' } : {}),
    iso: preset && 'iso' in preset ? preset.iso : null,
    logoId: preset?.logoId, searchTerm: defaultLogoSearch(brand), searchEdited: false, dirty: false,
  };
}

// 기본값(꺼짐·빈 값)은 키를 뺀다. 자동 노출을 꺼도 입력한 스펙은 남겨 다시 켜면 그대로 보인다
function cameraExposure(draft: PresetDraft): Pick<Camera, 'autoExposure' | 'apertureSpec' | 'shutterSpec'> {
  const apertureSpec = draft.apertureSpec?.trim() ?? ''; const shutterSpec = draft.shutterSpec?.trim() ?? '';
  return { ...(draft.autoExposure ? { autoExposure: true } : {}), ...(apertureSpec ? { apertureSpec } : {}), ...(shutterSpec ? { shutterSpec } : {}) };
}

/** 백업 가져오기 확인 문구 — 띠 디자인이 든 백업이면 디자인 교체도 개수와 함께 알린다. */
export function restoreDescription(data: PresetData | null): string {
  const base = `카메라 ${data?.cameras.length ?? 0}개와 필름 ${data?.films.length ?? 0}개로 기존 프리셋과 로고를 교체합니다. 백업에 없는 카메라·필름은 삭제되고, 앨범 사진의 해당 연결이 끊깁니다.`;
  return data?.designs ? `${base} 내 띠 디자인도 백업의 ${data.designs.length}개로 교체하고, 백업에 없는 디자인은 삭제합니다.` : base;
}

export function PresetsDialog({ isOpen, onOpenChange, data, loading, onDataChange, designs, onDesignsChange, onDesignSaved, photographer = '', cameraPrefill, mode = 'film' }: Props) {
  const digital = mode === 'digital';
  const [tab, setTab] = useState<PresetTab>('presets');
  const [designDirty, setDesignDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // 닫기 확인 후 띠 디자인 편집 상태를 버리려고 패널을 다시 마운트한다
  const [designSession, setDesignSession] = useState(0);
  const changeDesignDirty = useCallback((dirty: boolean) => setDesignDirty(dirty), []);
  const [draft, setDraft] = useState<PresetDraft | null>(() => cameraPrefill ? newDraft('camera', undefined, cameraPrefill) : null);
  const [drawerOpen, setDrawerOpen] = useState(Boolean(cameraPrefill));
  const [logoSearch, setLogoSearch] = useState(emptyLogoSearch);
  const { candidates, term: appliedSearch, continuation } = logoSearch;
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [formError, setFormError] = useState('');
  const [working, setWorking] = useState(false);
  const [restoreData, setRestoreData] = useState<PresetData | null>(null);
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgress | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const formSession = useRef(0);
  const pendingInput = useRef<{ key: string; session: number } | null>(null);
  const toast = useToast();
  const dirty = drawerOpen && Boolean(draft?.dirty);
  function hasUnsavedChanges() {
    return Boolean(drawerOpen && draft && (draft.dirty || (pendingInput.current?.key === draft.key && pendingInput.current.session === formSession.current)));
  }

  // Keep the last form mounted while the drawer's exit animation completes.
  function clearForm() { formSession.current += 1; pendingInput.current = null; setDrawerOpen(false); }
  function inputEdited(key: string) {
    const session = formSession.current;
    pendingInput.current = { key, session };
    // NumberInput commits its own pending text after the input event; let it finish first.
    window.setTimeout(() => {
      if (formSession.current !== session) return;
      setDraft((current) => current?.key === key && !current.dirty ? { ...current, dirty: true } : current);
    }, 0);
  }
  async function refresh() { onDataChange(await readPresets()); }
  async function refreshAfterFailure() { try { await refresh(); } catch { /* Preserve the original error. */ } }
  function changeOpen(open: boolean) {
    if (working || (!open && drawerOpen)) return;
    // 저장하지 않은 띠 디자인이 있으면 편집기 닫기처럼 확인을 받는다
    if (!open && designDirty) { setConfirmClose(true); return; }
    if (!open) { setDesignSession((value) => value + 1); setDesignDirty(false); setTab('presets'); }
    if (!open) { clearForm(); setRestoreData(null); setDeleteTarget(null); setError(''); setWarning(''); }
    onOpenChange(open);
  }
  function openForm(kind: PresetKind, preset?: Camera | Film) {
    if (working || drawerOpen) return;
    formSession.current += 1; pendingInput.current = null;
    setDeleteTarget(null); setDraft(newDraft(kind, preset)); setLogoSearch(emptyLogoSearch); setFormError(''); setDrawerOpen(true);
  }
  async function save(event: FormEvent<HTMLElement>) {
    event.preventDefault();
    if (!draft || working) return;
    const brand = draft.brand.trim(); const name = draft.name.trim();
    if (!brand || !name) { setFormError('브랜드와 이름을 입력해 주세요.'); return; }
    setWorking(true); setFormError(''); setWarning('');
    try {
      const id = draft.id ?? crypto.randomUUID();
      let cleanupFailed: boolean;
      if (draft.kind === 'camera') ({ cleanupFailed } = await savePreset('cameras', { id, brand, model: name, lens: draft.lens.trim(), logoId: draft.logoId, ...cameraExposure(draft) }, draft.pendingLogo));
      else {
        const iso = draft.iso;
        if (iso === null || !Number.isInteger(iso) || iso < 1 || iso > 1000000) throw new Error('ISO는 1 이상의 정수로 입력해 주세요.');
        ({ cleanupFailed } = await savePreset('films', { id, brand, name, iso, logoId: draft.logoId }, draft.pendingLogo));
      }
      let refreshFailed = false;
      try { await refresh(); } catch { refreshFailed = true; }
      if (draft.pendingLogo) toast({ body: '로고를 저장했습니다.', uniqueID: 'logo-save' });
      toast({ body: '프리셋을 저장했습니다.', uniqueID: 'preset-save' });
      clearForm();
      if (cleanupFailed || refreshFailed) setWarning([cleanupFailed ? '사용하지 않는 로고를 정리하지 못했습니다.' : '', refreshFailed ? '목록을 다시 불러오지 못했습니다.' : ''].filter(Boolean).join(' '));
    } catch (failure) { await refreshAfterFailure(); setFormError(describeError(failure)); }
    finally { setWorking(false); }
  }
  async function search() {
    if (!draft || working) return;
    const term = draft.searchTerm;
    setWorking(true); setLogoSearch(emptyLogoSearch); setFormError('');
    try { const results = await searchLogos(term); setLogoSearch((previous) => updateLogoSearch(previous, term, results, false)); }
    catch (failure) { setFormError(`${describeError(failure)} 인터넷 연결을 확인해 주세요.`); }
    finally { setWorking(false); }
  }
  async function moreLogos() {
    if (!appliedSearch || !continuation || working) return;
    setWorking(true); setFormError('');
    try {
      const results = await searchLogos(appliedSearch, continuation);
      setLogoSearch((previous) => updateLogoSearch(previous, appliedSearch, results, true));
    } catch (failure) { setFormError(`${describeError(failure)} 인터넷 연결을 확인해 주세요.`); }
    finally { setWorking(false); }
  }
  async function selectLogo(candidate: LogoCandidate) {
    if (working) return;
    setWorking(true); setFormError('');
    try {
      const blob = await downloadLogo(candidate);
      const logo: StoredLogo = { id: crypto.randomUUID(), blob, sourceUrl: candidate.sourceUrl, title: candidate.title };
      setDraft((current) => current ? { ...current, logoId: logo.id, pendingLogo: logo, dirty: true } : current);
    } catch (failure) { setFormError(`${describeError(failure)} 인터넷 연결을 확인해 주세요.`); }
    finally { setWorking(false); }
  }
  async function selectUploadedLogo(file: File) {
    if (!drawerOpen || working) return;
    setWorking(true); setFormError('');
    try {
      const blob = await prepareUploadedLogo(file);
      const logo: StoredLogo = { id: crypto.randomUUID(), blob, sourceUrl: '', title: file.name.trim() || '직접 올린 로고' };
      setDraft((current) => current ? { ...current, logoId: logo.id, pendingLogo: logo, dirty: true } : current);
    } catch (failure) { setFormError(describeError(failure, '이미지를 읽을 수 없습니다.')); }
    finally { setWorking(false); }
  }
  function changeDraft(next: PresetDraft) {
    if (next.searchTerm !== draft?.searchTerm) setLogoSearch(emptyLogoSearch);
    setDraft(next);
  }
  async function removePreset(target: DeleteTarget) {
    if (working || hasUnsavedChanges()) return;
    setWorking(true); setError('');
    try {
      await deletePreset(target.kind === 'camera' ? 'cameras' : 'films', target.id);
      await refresh(); setDeleteTarget(null);
      toast({ body: '프리셋을 삭제했습니다.', uniqueID: 'preset-delete' });
    } catch (failure) { await refreshAfterFailure(); setError(describeError(failure)); setDeleteTarget(null); }
    finally { setWorking(false); }
  }
  async function requestRestore(file: File | undefined) {
    if (!file || hasUnsavedChanges()) return;
    try { clearForm(); setRestoreData(parseBackup(await file.text())); setError(''); }
    catch (failure) { setError(`백업을 읽지 못했습니다. ${describeError(failure)}`); }
  }
  async function confirmRestore() {
    if (!restoreData || working) return;
    setWorking(true); setError('');
    try {
      const { designsSkipped, designsFailed } = await replacePresets(restoreData, setRestoreProgress); await refresh(); setRestoreData(null);
      toast({ body: '백업을 가져왔습니다.', uniqueID: 'backup-import' });
      if (designsSkipped) setWarning('띠 디자인은 DB 업데이트 전이라 가져오지 못했습니다. 카메라·필름은 교체됐습니다.');
      else if (designsFailed) setWarning('띠 디자인은 가져오지 못했습니다. 카메라·필름은 교체됐습니다.');
    } catch (failure) { await refreshAfterFailure(); setError(describeError(failure)); setRestoreData(null); }
    finally { setWorking(false); setRestoreProgress(null); }
  }
  function formTrigger(kind: PresetKind, preset?: Camera | Film) {
    const label = preset ? `수정: ${preset.brand} ${'model' in preset ? preset.model : preset.name}` : `${kind === 'camera' ? '카메라' : '필름'} 추가`;
    return <IconButton label={label} tooltip={preset ? '수정' : label} variant="ghost" size={preset ? 'sm' : 'md'} isDisabled={working || loading} icon={<Icon icon={preset ? PencilSquareIcon : PlusIcon} />} onClick={() => openForm(kind, preset)} />;
  }
  function deletePopover(kind: PresetKind, preset: Camera | Film) {
    const target = { kind, id: preset.id };
    const active = deleteTarget?.kind === kind && deleteTarget.id === preset.id;
    const name = `${preset.brand} ${'model' in preset ? preset.model : preset.name}`;
    return <Popover label="프리셋 삭제" width={260} alignment="end" isModal={false} isOpen={active} onOpenChange={(open) => { if (working || hasUnsavedChanges()) return; setDeleteTarget(open ? target : null); }} content={<VStack className="delete-confirmation" gap={3}><Text as="p">{name} 프리셋을 삭제할까요?</Text><HStack className="form-actions"><ActionButton label="취소" variant="ghost" isDisabled={working} onClick={() => setDeleteTarget(null)} /><ActionButton label="삭제" variant="primary" isDisabled={working} onClick={() => { void removePreset(target); }} /></HStack></VStack>}>
      {(trigger) => <IconButton {...trigger} label={`삭제: ${name}`} tooltip="삭제" variant="ghost" size="sm" isDisabled={working || dirty} icon={<Icon icon={TrashIcon} />} />}
    </Popover>;
  }
  const drawerTitle = draft ? `${draft.kind === 'camera' ? '카메라' : '필름'} ${draft.id ? '수정' : '추가'}` : '프리셋';
  const selectedLogo = draft?.pendingLogo ?? data.logos.find((logo) => logo.id === draft?.logoId);
  function changeDrawerOpen(open: boolean) { if (!open && !working) clearForm(); }

  return <><Dialog className="preset-dialog" isOpen={isOpen} onOpenChange={changeOpen} width={920} maxHeight="90dvh" purpose="info">
    <DialogHeader title="프리셋" onOpenChange={changeOpen} hasDivider={false} endContent={<HStack className="backup-actions"><ActionButton label="가져오기" size="sm" icon={<Icon icon={ArrowUpTrayIcon} />} isDisabled={loading || working || drawerOpen || Boolean(restoreData)} onClick={() => importInput.current?.click()} /></HStack>} />
    {isOpen && <VStack className="preset-modal-body">
      <VStack role="status" aria-live="polite">{error && <Banner status="error" title={error} container="section" />}</VStack>
      {warning && <VStack role="status" aria-live="polite"><Banner status="warning" title={warning} container="section" /></VStack>}
      <FileInput label="백업 가져오기" isLabelHidden ref={importInput} value={null} accept="application/json,.json" onChange={(files) => { void requestRestore(Array.isArray(files) ? files[0] : files ?? undefined); }} containerClassName="file-picker-control" />
        <TabList value={tab} onChange={(value) => setTab(value === 'designs' ? 'designs' : 'presets')} role="tablist" hasDivider>
          <Tab id="preset-tab-presets-trigger" value="presets" label={digital ? '카메라' : '카메라·필름'} panelId="preset-tab-presets" />
          <Tab id="preset-tab-designs-trigger" value="designs" label="띠 디자인" panelId="preset-tab-designs" />
        </TabList>
        <div id="preset-tab-presets" role="tabpanel" aria-labelledby="preset-tab-presets-trigger" hidden={tab !== 'presets'}>
        <Grid className={digital ? 'preset-columns is-single' : 'preset-columns'}>
          <VStack as="section" className="preset-list" aria-labelledby="camera-title">
            <HStack className="section-heading"><Heading level={2} id="camera-title">카메라</Heading>{formTrigger('camera')}</HStack>
            <ScrollableArea label="카메라 목록" className="preset-items-scroll"><VStack className="preset-items">{loading ? <div className="preset-skeletons" aria-label="카메라 불러오는 중">{[0, 1, 2].map((i) => <Skeleton key={i} height={54} radius="none" index={i} />)}</div> : data.cameras.map((camera) => <HStack as="article" key={camera.id} className="preset-item"><HStack className="preset-item-main"><LogoThumbnail logo={data.logos.find((logo) => logo.id === camera.logoId)} className="preset-logo" /><VStack className="preset-item-copy"><Text as="p" type="supporting">{camera.brand}</Text><Heading level={3}>{camera.model}</Heading><Text as="p" type="supporting">{camera.lens || '렌즈 정보 없음'}</Text></VStack></HStack><HStack className="item-actions">{formTrigger('camera', camera)}{deletePopover('camera', camera)}</HStack></HStack>)}</VStack></ScrollableArea>
          </VStack>
          {!digital && <VStack as="section" className="preset-list" aria-labelledby="film-title">
            <HStack className="section-heading"><Heading level={2} id="film-title">필름</Heading>{formTrigger('film')}</HStack>
            <ScrollableArea label="필름 목록" className="preset-items-scroll"><VStack className="preset-items">{loading ? <div className="preset-skeletons" aria-label="필름 불러오는 중">{[0, 1, 2].map((i) => <Skeleton key={i} height={54} radius="none" index={i} />)}</div> : data.films.map((film) => <HStack as="article" key={film.id} className="preset-item"><HStack className="preset-item-main"><LogoThumbnail logo={data.logos.find((logo) => logo.id === film.logoId)} className="preset-logo" /><VStack className="preset-item-copy"><Text as="p" type="supporting">{film.brand}</Text><Heading level={3}>{film.name}</Heading><Text as="p" type="supporting">ISO {film.iso}</Text></VStack></HStack><HStack className="item-actions">{formTrigger('film', film)}{deletePopover('film', film)}</HStack></HStack>)}</VStack></ScrollableArea>
          </VStack>}
        </Grid>
        </div>
        {/* 탭을 옮겨도 편집 중인 디자인이 남도록 숨기기만 한다 */}
        <div id="preset-tab-designs" role="tabpanel" aria-labelledby="preset-tab-designs-trigger" hidden={tab !== 'designs'} className="design-tab">
          <StripDesignsPanel key={designSession} designs={designs} available={stripDesignsAvailable()} cameras={data.cameras} films={data.films} logos={data.logos} onDesignsChange={onDesignsChange} onDesignSaved={onDesignSaved} onDirtyChange={changeDesignDirty} photographer={photographer} mode={mode} />
        </div>
    </VStack>}
  </Dialog>
    <AlertDialog isOpen={confirmClose} onOpenChange={(open) => { if (!open) setConfirmClose(false); }} title="프리셋 닫기" description="저장하지 않은 띠 디자인이 사라집니다." actionLabel="닫기" cancelLabel="취소" onAction={() => { setConfirmClose(false); setDesignDirty(false); setDesignSession((value) => value + 1); setTab('presets'); clearForm(); setRestoreData(null); setDeleteTarget(null); setError(''); setWarning(''); onOpenChange(false); }} />
    <AlertDialog isOpen={Boolean(restoreData)} onOpenChange={(open) => { if (!open && !working) setRestoreData(null); }} title="백업 가져오기" description={restoreProgress ? (restoreProgress.stage === 'upload' ? `로고 업로드 ${Math.min(restoreProgress.completed + 1, restoreProgress.total)}/${restoreProgress.total} · ${restoreProgress.percent}%` : '프리셋 저장 중...') : restoreDescription(restoreData)} actionLabel="교체" cancelLabel="취소" isActionLoading={working} onAction={() => { void confirmRestore(); }} />
    <Drawer className="preset-drawer" isOpen={drawerOpen} onOpenChange={changeDrawerOpen} label={drawerTitle} side="end" width={420} hasScrim purpose={dirty ? 'form' : 'info'}>
      <Layout defaultHasDividers={false}
        header={<DrawerHeader title={drawerTitle} onOpenChange={changeDrawerOpen} hasDivider={false} />}
        content={<LayoutContent label="프리셋 입력">{draft && <PresetForm draft={draft} selectedLogo={selectedLogo} candidates={candidates} appliedSearch={appliedSearch} hasMore={Boolean(continuation)} error={formError} working={working} isActive={drawerOpen} exposureAvailable={cameraExposureAvailable()} onChange={changeDraft} onInputEdited={inputEdited} onSearch={() => { void search(); }} onMore={() => { void moreLogos(); }} onChooseLogo={(candidate) => { void selectLogo(candidate); }} onUploadLogo={(file) => { void selectUploadedLogo(file); }} onSave={(event) => { void save(event); }} />}</LayoutContent>}
        footer={<LayoutFooter hasDivider={false}><HStack className="form-actions"><ActionButton label="취소" variant="ghost" isDisabled={working} onClick={clearForm} /><ActionButton label={working ? '저장 중...' : '프리셋 저장'} type="submit" form="preset-drawer-form" variant="primary" isDisabled={working} /></HStack></LayoutFooter>}
      />
    </Drawer>
  </>;
}
