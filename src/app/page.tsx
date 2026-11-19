'use client';

import { AdjustmentsHorizontalIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { DateInput } from '@astryxdesign/core/DateInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { useEntryAnimation } from '@astryxdesign/core/hooks';
import { Icon } from '@astryxdesign/core/Icon';
import { Popover } from '@astryxdesign/core/Popover';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type DragEvent } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { AlbumGrid } from '@/components/AlbumGrid';
import { FloatingField } from '@/components/FloatingField';
import { Header } from '@/components/Header';
import { PresetsDialog } from '@/components/PresetsDialog';
import { StripEditor } from '@/components/StripEditor';
import { describeError } from '@/lib/errors';
import { loadAlbumPhoto, renderAlbumImages, saveAlbumPhoto, type AlbumInputs } from '@/lib/album';
import { editorSnapshot, hasUnsavedEdits, type AlbumChange, type EditorSnapshot } from '@/lib/album-gallery';
import { downloadBlob, loadImage } from '@/lib/download';
import { preventFileNavigation } from '@/lib/drag';
import { loadFrameFonts } from '@/lib/font';
import { drawFrame } from '@/lib/frame';
import { calculateLayout, type FrameLayout } from '@/lib/layout';
import { loadLogo } from '@/lib/logo';
import type { PresetData } from '@/lib/models';
import { clearLogoCache, readPresets, selectedLogoOrThrow } from '@/lib/presets-repo';
import { deriveSlots, type FrameSlots, type LogoOverride, type SlotOverrides, type TextSlot } from '@/lib/slots';
import { createClient } from '@/lib/supabase/browser';
import { abortPendingUploads, enableUploads } from '@/lib/storage';

const emptyPresets: PresetData = { cameras: [], films: [], logos: [] };
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function subscribeToday() { return () => {}; }
function serverToday() { return ''; }

interface PreviewProps {
  image: HTMLImageElement;
  slots: FrameSlots;
  logo: HTMLImageElement | null;
  overrides: SlotOverrides;
  hasCameraLogo: boolean;
  hasFilmLogo: boolean;
  onText: (slot: TextSlot, value: string) => void;
  onLogo: (value: LogoOverride | undefined) => void;
  onReset: (slot: TextSlot | 'logo') => void;
  onError: (message: string) => void;
}
function FramePreview({ image, slots, logo, overrides, hasCameraLogo, hasFilmLogo, onText, onLogo, onReset, onError }: PreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [layout, setLayout] = useState<FrameLayout | null>(null);
  const entryStyle = useEntryAnimation('fadeIn');
  useEffect(() => {
    let cancelled = false;
    async function render() {
      await loadFrameFonts(slots);
      if (cancelled || !canvas.current) return;
      const target = canvas.current;
      const dimensions = calculateLayout(image.naturalWidth, image.naturalHeight);
      const scale = Math.min(1, 1400 / dimensions.width, 1400 / dimensions.height);
      target.width = Math.max(1, Math.round(dimensions.width * scale));
      target.height = Math.max(1, Math.round(dimensions.height * scale));
      const context = target.getContext('2d');
      if (!context) throw new Error('미리보기를 그릴 수 없습니다.');
      setLayout(drawFrame(context, image, slots, logo, scale));
    }
    render().catch(() => { if (!cancelled) onError('미리보기를 그릴 수 없습니다. 글꼴과 이미지를 확인해 주세요.'); });
    return () => { cancelled = true; };
  }, [image, slots, logo, onError]);
  const dimensions = calculateLayout(image.naturalWidth, image.naturalHeight);
  return <VStack className="frame-preview" xstyle={layout ? entryStyle ?? undefined : undefined} style={{ width: `min(100%, ${700 * dimensions.width / dimensions.height}px)`, visibility: layout ? 'visible' : 'hidden' }}>
    <canvas className="frame-canvas" ref={canvas} role="img" aria-label="사진과 캡션 띠 미리보기" />
    {layout && <StripEditor layout={layout} slots={slots} overrides={overrides} hasCameraLogo={hasCameraLogo} hasFilmLogo={hasFilmLogo} onText={onText} onLogo={onLogo} onReset={onReset} />}
  </VStack>;
}

function Editor({ onSignOut }: { onSignOut: () => void }) {
  const [presets, setPresets] = useState<PresetData>(emptyPresets);
  const [failedLogoIds, setFailedLogoIds] = useState<string[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [cameraId, setCameraId] = useState('none');
  const [filmId, setFilmId] = useState('none');
  const today = useSyncExternalStore(subscribeToday, localToday, serverToday);
  const [selectedDate, setDate] = useState<string | null>(null);
  const date = selectedDate ?? today;
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [shutter, setShutter] = useState('');
  const [photographer, setPhotographer] = useState('thewronghand');
  const [overrides, setOverrides] = useState<SlotOverrides>({});
  const [photo, setPhoto] = useState<{ image: HTMLImageElement; name: string; original: Blob } | null>(null);
  const [albumPhotoId, setAlbumPhotoId] = useState<string | null>(null);
  const [loadedLogo, setLoadedLogo] = useState<{ id: string; image: HTMLImageElement } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [albumBusy, setAlbumBusy] = useState(false);
  const [albumOpening, setAlbumOpening] = useState(false);
  const [albumChanges, setAlbumChanges] = useState<AlbumChange[]>([]);
  const [pendingOpenId, setPendingOpenId] = useState<string | null>(null);
  const [saveProgress, setSaveProgress] = useState<{ label: string; percent?: number; done?: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const editorGrid = useRef<HTMLDivElement>(null);
  const progressTimer = useRef<number | undefined>(undefined);
  const photoSequence = useRef(0);
  const pendingAlbumId = useRef<string | null>(null);
  const savedSnapshot = useRef<EditorSnapshot | null>(null);
  const pendingOpenDecision = useRef<((open: boolean) => void) | null>(null);
  const changeSequence = useRef(0);
  const toast = useToast();
  const camera = presets.cameras.find((item) => item.id === cameraId);
  const film = presets.films.find((item) => item.id === filmId);
  const slots = useMemo(() => deriveSlots({ date, iso, aperture, shutter, photographer, camera, film }, overrides), [date, iso, aperture, shutter, photographer, camera, film, overrides]);
  const logoId = slots.logo.kind === 'image' ? slots.logo.logoId : undefined;
  const activeLogo = loadedLogo && loadedLogo.id === logoId ? loadedLogo : null;
  const inputs: AlbumInputs = { date, cameraId, filmId, iso, aperture, shutter, photographer, overrides };
  const currentSnapshot = photo ? editorSnapshot(photo.original, inputs, slots) : null;
  const handleAlbumChange = useCallback((sequence: number) => setAlbumChanges((previous) => previous.filter((change) => change.sequence !== sequence)), []);

  useEffect(() => {
    let cancelled = false;
    readPresets().then((data) => { if (!cancelled) { setPresets(data); setFailedLogoIds(data.failedLogoIds); setPresetsLoading(false); } }).catch(() => { if (!cancelled) { setMessage('프리셋을 불러오지 못했습니다.'); setPresetsLoading(false); } });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    enableUploads();
    return () => { abortPendingUploads(); window.clearTimeout(progressTimer.current); pendingOpenDecision.current?.(false); pendingOpenDecision.current = null; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const logo = presets.logos.find((item) => item.id === logoId);
    if (logo) loadLogo(logo.blob).then((image) => { if (!cancelled) setLoadedLogo({ id: logo.id, image }); }).catch(() => { if (!cancelled) setMessage('저장된 로고 이미지를 읽을 수 없습니다.'); });
    return () => { cancelled = true; };
  }, [logoId, presets.logos]);
  useEffect(() => {
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => { window.removeEventListener('dragover', preventFileNavigation); window.removeEventListener('drop', preventFileNavigation); };
  }, []);

  function updatePresets(data: PresetData) {
    setPresets(data);
    setFailedLogoIds('failedLogoIds' in data && Array.isArray(data.failedLogoIds) ? data.failedLogoIds.filter((id): id is string => typeof id === 'string') : []);
    setCameraId((id) => id === 'none' || data.cameras.some((item) => item.id === id) ? id : 'none');
    setFilmId((id) => id === 'none' || data.films.some((item) => item.id === id) ? id : 'none');
  }
  async function openAlbumPhoto(id: string) {
    const sequence = ++photoSequence.current;
    setAlbumOpening(true);
    try {
      const loaded = await loadAlbumPhoto(id);
      if (sequence !== photoSequence.current) return;
      setPhoto({ image: loaded.image, original: loaded.original, name: loaded.name });
      setAlbumPhotoId(loaded.id); pendingAlbumId.current = null;
      setDate(loaded.inputs.date); setCameraId(loaded.inputs.cameraId); setFilmId(loaded.inputs.filmId);
      setIso(loaded.inputs.iso); setAperture(loaded.inputs.aperture); setShutter(loaded.inputs.shutter);
      setPhotographer(loaded.inputs.photographer); setOverrides(loaded.inputs.overrides); setMessage('');
      const openedSlots = deriveSlots({ ...loaded.inputs, camera: presets.cameras.find((item) => item.id === loaded.inputs.cameraId), film: presets.films.find((item) => item.id === loaded.inputs.filmId) }, loaded.inputs.overrides);
      savedSnapshot.current = editorSnapshot(loaded.original, loaded.inputs, openedSlots);
      editorGrid.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) { if (sequence === photoSequence.current) throw error; }
    finally { setAlbumOpening(false); }
  }
  function decideOpen(open: boolean) {
    setPendingOpenId(null);
    pendingOpenDecision.current?.(open);
    pendingOpenDecision.current = null;
  }
  async function requestOpenAlbum(id: string) {
    if (hasUnsavedEdits(currentSnapshot, savedSnapshot.current)) {
      const confirmed = await new Promise<boolean>((resolve) => { pendingOpenDecision.current = resolve; setPendingOpenId(id); });
      if (!confirmed) return;
    }
    await openAlbumPhoto(id);
  }
  function finishProgress(label: string) {
    window.clearTimeout(progressTimer.current);
    setSaveProgress({ label, percent: 100, done: true });
    progressTimer.current = window.setTimeout(() => setSaveProgress(null), 5000);
  }
  async function choosePhoto(file: File | undefined) {
    if (!file || albumBusy) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) { setMessage('JPG 또는 PNG 사진을 선택해 주세요.'); return; }
    const sequence = ++photoSequence.current;
    try {
      const image = await loadImage(file);
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty image');
      if (sequence !== photoSequence.current) return;
      photoSequence.current += 1;
      setPhoto({ image, name: file.name, original: file }); setAlbumPhotoId(null); pendingAlbumId.current = null; setMessage('');
    } catch { if (sequence === photoSequence.current) setMessage('사진을 읽을 수 없습니다. 다른 파일을 선택해 주세요.'); }
  }
  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault(); setDragging(false); void choosePhoto(event.dataTransfer.files[0]);
  }
  function chooseFilm(id: string) {
    setFilmId(id);
    const selected = presets.films.find((item) => item.id === id);
    if (selected) setIso(String(selected.iso));
  }
  function resetSlot(key: TextSlot | 'logo') {
    setOverrides((previous) => { const next = { ...previous }; delete next[key]; return next; });
  }
  function setLogo(logo: LogoOverride | undefined) {
    setOverrides((previous) => { const next = { ...previous }; if (logo) next.logo = logo; else delete next.logo; return next; });
  }
  async function exportImage(format: 'jpeg' | 'png') {
    if (!photo || busy || albumOpening) return;
    setBusy(true); setMessage('');
    try {
      const stored = selectedLogoOrThrow(logoId, presets, failedLogoIds);
      await loadFrameFonts(slots);
      const layout = calculateLayout(photo.image.naturalWidth, photo.image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = layout.width; canvas.height = layout.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas');
      const exportLogo = stored ? await loadLogo(stored.blob) : null;
      drawFrame(context, photo.image, slots, exportLogo, 1, format === 'jpeg');
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, `image/${format}`, 0.95));
      if (!blob) throw new Error('blob');
      downloadBlob(blob, `${photo.name.replace(/\.[^.]+$/, '') || 'photo'}-filmstrip.${format === 'jpeg' ? 'jpg' : 'png'}`);
      // 파일로 내보내기는 앨범 저장이 아니므로 '저장됨' 기준을 바꾸지 않는다(다시 편집할 수 없는 jpg만 남기 때문)
      finishProgress('이미지를 저장했습니다.');
      canvas.width = 1; canvas.height = 1;
    } catch (error) { setMessage(describeError(error, '이미지를 내보내지 못했습니다. 이미지 크기와 로고를 확인해 주세요.')); }
    finally { setBusy(false); }
  }
  async function saveToAlbum() {
    if (!photo || busy || albumBusy || albumOpening) return;
    const sequence = photoSequence.current;
    const snapshot = editorSnapshot(photo.original, inputs, slots);
    const changeKind = albumPhotoId ? 'update' : 'insert';
    setAlbumBusy(true); setMessage('');
    window.clearTimeout(progressTimer.current);
    setSaveProgress({ label: '이미지 렌더링 중' });
    try {
      if (!albumPhotoId && !pendingAlbumId.current) pendingAlbumId.current = crypto.randomUUID();
      const stored = selectedLogoOrThrow(logoId, presets, failedLogoIds);
      const logo = stored ? await loadLogo(stored.blob) : null;
      const images = await renderAlbumImages(photo.image, slots, logo);
      const result = await saveAlbumPhoto({
        id: albumPhotoId, newId: albumPhotoId ? undefined : pendingAlbumId.current ?? undefined,
        original: photo.original, originalFilename: photo.name, originalWidth: photo.image.naturalWidth, originalHeight: photo.image.naturalHeight, images,
        inputs,
      }, (progress) => {
        const labels = { original: '원본 업로드', rendered: '완성본 업로드', thumbnail: '썸네일 업로드', database: '앨범에 저장 중' };
        setSaveProgress({ label: labels[progress.stage], percent: progress.percent });
      });
      if (sequence === photoSequence.current) { setAlbumPhotoId(result.id); pendingAlbumId.current = null; savedSnapshot.current = snapshot; }
      if (result.cleanupFailed) setMessage('앨범에 저장했지만 이전 이미지를 정리하지 못했습니다.');
      const change: AlbumChange = { id: result.id, kind: changeKind, sequence: ++changeSequence.current };
      setAlbumChanges((previous) => [...previous, change]);
      toast({ body: '앨범에 저장했습니다.', uniqueID: 'album-save' });
      finishProgress('앨범에 저장했습니다.');
    } catch (error) { setSaveProgress(null); setMessage(describeError(error, '앨범에 저장하지 못했습니다.')); }
    finally { setAlbumBusy(false); }
  }

  return <VStack className="app-shell">
    <Header onSignOut={onSignOut} />
    <VStack as="main" className="workspace">
      <Heading level={1} className="visually-hidden">편집기</Heading>
      <VStack role="status" aria-live="polite">{message && <Banner status="error" title={message} container="section" />}{!message && logoId && failedLogoIds.includes(logoId) && <Banner status="warning" title="로고를 불러오지 못했습니다. 새로고침해 주세요." container="section" />}</VStack>
      <FileInput label="사진 선택" isLabelHidden ref={fileInput} value={null} accept="image/jpeg,image/png" isDisabled={albumBusy} onChange={(files) => { void choosePhoto(Array.isArray(files) ? files[0] : files ?? undefined); }} containerClassName="file-picker-control" />
      <Grid className="editor-grid" ref={editorGrid}>
        <VStack as="section" className="preview-column" aria-label="미리보기">
          <HStack className={`preview-stage ${dragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={onDrop}>
            {photo ? <FramePreview key={photo.image.src} image={photo.image} slots={slots} logo={activeLogo?.image ?? null} overrides={overrides} hasCameraLogo={Boolean(camera?.logoId)} hasFilmLogo={Boolean(film?.logoId)} onText={(key, value) => setOverrides((previous) => ({ ...previous, [key]: value }))} onLogo={setLogo} onReset={resetSlot} onError={setMessage} /> : <HStack className="empty-state"><HStack className="empty-art" aria-hidden="true" /><VStack className="empty-copy" hAlign="start"><ActionButton label="사진 선택" variant="primary" size="lg" isDisabled={albumBusy} onClick={() => fileInput.current?.click()} /></VStack></HStack>}
          </HStack>
          <HStack className="photo-meta"><Text type="supporting">{photo ? photo.name : ''}</Text><Text type="supporting">{photo ? `${photo.image.naturalWidth.toLocaleString()} × ${photo.image.naturalHeight.toLocaleString()} px` : ''}</Text></HStack>
          {photo && <HStack className="preview-actions"><ActionButton label="다른 사진 선택" isDisabled={albumBusy} onClick={() => fileInput.current?.click()} /></HStack>}
        </VStack>
        <VStack as="aside" className="editor-panel" aria-label="촬영 정보">
          <HStack className="preset-open"><ActionButton label="프리셋" isDisabled={albumBusy || albumOpening} icon={<Icon icon={AdjustmentsHorizontalIcon} />} onClick={() => setPresetsOpen(true)} /></HStack>
          <FormLayout className="form-stack">
            <FloatingField hasValue={Boolean(date)} isDate><DateInput size="lg" label="촬영 날짜" value={(date || undefined) as ISODateString | undefined} onChange={(value) => setDate(value ?? '')} hasClear /></FloatingField>
            <FloatingField hasValue={cameraId !== 'none'}><Selector size="lg" label="카메라" isDisabled={presetsLoading} isLoading={presetsLoading} value={cameraId} onChange={setCameraId} options={[{ value: 'none', label: '선택 안 함' }, ...presets.cameras.map((item) => ({ value: item.id, label: `${item.brand} ${item.model}` }))]} /></FloatingField>
            <FloatingField hasValue={filmId !== 'none'}><Selector size="lg" label="필름" isDisabled={presetsLoading} isLoading={presetsLoading} value={filmId} onChange={chooseFilm} options={[{ value: 'none', label: '선택 안 함' }, ...presets.films.map((item) => ({ value: item.id, label: `${item.brand} ${item.name} · ISO ${item.iso}` }))]} /></FloatingField>
            <FloatingField hasValue={Boolean(iso)}><TextInput size="lg" label="ISO" value={iso} onChange={setIso} inputMode="numeric" placeholder="예: 100" /></FloatingField>
            <Grid className="form-row"><FloatingField hasValue={Boolean(aperture)}><TextInput size="lg" label="조리개" value={aperture} onChange={setAperture} placeholder="예: F5.6" /></FloatingField><FloatingField hasValue={Boolean(shutter)}><TextInput size="lg" label="셔터" value={shutter} onChange={setShutter} placeholder="예: 1/500" /></FloatingField></Grid>
            <FloatingField hasValue={Boolean(photographer)}><TextInput size="lg" label="촬영자 이름" value={photographer} onChange={setPhotographer} /></FloatingField>
          </FormLayout>
          <HStack className="export-bar export-controls"><ActionButton label={albumBusy ? '저장 중...' : albumPhotoId ? '앨범에 덮어쓰기' : '앨범에 저장'} variant="secondary" size="lg" isDisabled={!photo || busy || albumBusy || albumOpening} onClick={() => { void saveToAlbum(); }} /><Popover label="저장 형식" placement="above" alignment="end" isEnabled={Boolean(photo) && !busy && !albumBusy && !albumOpening} isOpen={exportOpen} onOpenChange={setExportOpen} content={<VStack className="export-formats">{(['jpeg', 'png'] as const).map((format) => <ActionButton key={format} label={format === 'jpeg' ? 'JPG로 저장' : 'PNG로 저장'} variant="ghost" size="lg" onClick={() => { setExportOpen(false); void exportImage(format); }} />)}</VStack>}><ActionButton label={busy ? '저장 중...' : '이미지 저장'} variant="primary" size="lg" isDisabled={!photo || busy || albumBusy || albumOpening} /></Popover></HStack>
        </VStack>
      </Grid>
      <AlbumGrid disabled={albumBusy || busy || presetsLoading} changes={albumChanges} onChangeHandled={handleAlbumChange} onOpen={requestOpenAlbum} onDeleted={(id) => { if (id === albumPhotoId) { setAlbumPhotoId(null); pendingAlbumId.current = null; savedSnapshot.current = null; } }} />
    </VStack>
    {saveProgress && <div className="album-save-progress" role="status" aria-live="polite"><ProgressBar label={saveProgress.label} value={saveProgress.percent} hasValueLabel={!saveProgress.done && saveProgress.percent !== undefined} isIndeterminate={saveProgress.percent === undefined} variant={saveProgress.done ? 'success' : 'accent'} /></div>}
    <AlertDialog isOpen={Boolean(pendingOpenId)} onOpenChange={(open) => { if (!open) decideOpen(false); }} title="사진 열기" description="저장하지 않은 편집 내용이 사라집니다." actionLabel="열기" cancelLabel="취소" onAction={() => decideOpen(true)} />
    <PresetsDialog isOpen={presetsOpen} onOpenChange={setPresetsOpen} data={presets} loading={presetsLoading} onDataChange={updatePresets} />
  </VStack>;
}

export default function Home() {
  const [authenticated, setAuthenticated] = useState(false);
  // 세션 확인 전에 로그인 화면이 잠깐 비치지 않도록 확인이 끝날 때까지 아무것도 그리지 않는다
  const [checked, setChecked] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [demo, setDemo] = useState<{ component: ComponentType<{ count: number }>; count: number } | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      const count = Number(new URLSearchParams(window.location.search).get('mosaicDemo'));
      if (Number.isInteger(count) && count > 0) {
        void import('@/components/MosaicDemo').then(({ default: component }) => setDemo({ component, count: Math.min(count, 100) }));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { data: { subscription } } = createClient().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { controller.abort(); abortPendingUploads(); clearLogoCache(); setAuthenticated(false); setChecked(true); }
    });
    async function checkSession() {
      try {
        const response = await fetch('/api/auth/session', { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.ok) { setAuthenticated(true); return; }
        const url = new URL(window.location.href);
        const error = url.searchParams.get('auth_error');
        // 새로고침 때 같은 오류가 다시 뜨지 않도록 읽은 뒤 주소에서 지운다
        if (error) { url.searchParams.delete('auth_error'); window.history.replaceState(null, '', url); }
        if (response.status === 403 || error === 'forbidden') setAuthMessage('허용되지 않은 계정입니다.');
        else if (error === 'login') setAuthMessage('로그인하지 못했습니다. 다시 시도해 주세요.');
        else if (response.status !== 401) setAuthMessage('로그인 상태를 확인할 수 없습니다.');
      } catch {
        if (!controller.signal.aborted) setAuthMessage('로그인 상태를 확인할 수 없습니다.');
      } finally {
        if (!controller.signal.aborted) setChecked(true);
      }
    }
    void checkSession();
    return () => { controller.abort(); subscription.unsubscribe(); };
  }, []);

  async function signIn() {
    setAuthMessage('');
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) setAuthMessage('로그인하지 못했습니다. 다시 시도해 주세요.');
    } catch { setAuthMessage('로그인하지 못했습니다. 다시 시도해 주세요.'); }
  }

  if (demo) { const Demo = demo.component; return <Demo count={demo.count} />; }
  if (authenticated) return <Editor onSignOut={() => { clearLogoCache(); setAuthenticated(false); setChecked(true); setAuthMessage(''); }} />;
  if (!checked) return null;
  return <VStack as="main" className="login-screen">
    <Heading level={1} className="wordmark"><img src="/filmstrip-logo.svg" alt="" width={27} height={27} />filmstrip.</Heading>
    <Button label="Google로 로그인" variant="primary" size="lg" clickAction={signIn} />
    <VStack role="status" aria-live="polite" className="login-status">{authMessage && <Banner status="error" title={authMessage} container="section" />}</VStack>
  </VStack>;
}
