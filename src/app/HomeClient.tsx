'use client';

import { AdjustmentsHorizontalIcon, ArrowUturnLeftIcon, ArrowUturnRightIcon, ArrowsRightLeftIcon } from '@heroicons/react/24/outline';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { useEntryAnimation } from '@astryxdesign/core/hooks';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type DragEvent, type RefObject } from 'react';
import { ActionButton } from '@/components/ActionButton';
import { AlbumGrid, albumSaveChange, type AlbumGridChange } from '@/components/AlbumGrid';
import { CoverLanding } from '@/components/CoverLanding';
import { COVERS } from '@/covers';
import type { CoverAssets } from '@/covers/assets';
import type { CoverEntry } from '@/covers/types';
import { AlbumLoadingPreview, type AlbumPlaceholder } from '@/components/AlbumLoadingPreview';
import { FloatingField } from '@/components/FloatingField';
import { GuestAlbum } from '@/components/GuestAlbum';
import { Header } from '@/components/Header';
import { PresetsDialog, type CameraPrefill } from '@/components/PresetsDialog';
import { SavePopover, type PreparedSave, type SavePhoto } from '@/components/SavePopover';
import { StripEditor } from '@/components/StripEditor';
import { describeError } from '@/lib/errors';
import { matchCameraPreset, photoInputs, touchedExifKey, touchedForNewBatch, withoutExifText, type PhotoExif, type TouchedField } from '@/lib/exif';
import { readPhotosExif } from '@/lib/exif-read';
import { loadAlbumPhoto, prepareAlbumPhoto, saveAlbumPhoto, type AlbumInputs } from '@/lib/album';
import { editorBatchSnapshot, hasUnsavedEdits, isAlbumPhotoCurrent, markAlbumPhotoSaved, openedAlbumState, updateAlbumPhotoPublic, withPhotoTransform, type EditorSnapshot, type AlbumItem } from '@/lib/album-gallery';
import { publicColumnAvailable } from '@/lib/album-visibility';
import type { AlbumViewMode } from '@/lib/album-view';
import { loadImage } from '@/lib/download';
import { preventFileNavigation } from '@/lib/drag';
import { loadFrameFonts } from '@/lib/font';
import type { HomeInitial, OwnerInitialAlbum } from '@/lib/home-initial';
import { LOGIN_NEXT_COOKIE, LOGIN_NEXT_MAX_AGE, type ProfileMode } from '@/lib/profile';
import { drawFrame, type LogoImages } from '@/lib/frame';
import { calculateLayout, type FrameLayout } from '@/lib/layout';
import { loadLogo } from '@/lib/logo';
import type { PresetData } from '@/lib/models';
import { clearLogoCache, readPresets, selectedLogoOrThrow } from '@/lib/presets-repo';
import { createPreviewThumbnail } from '@/lib/preview-thumbnail';
import { changeStripDesign, deriveSlots, initialSlotOverrides, refreshStripDesign, isDefaultExposureSpec, LOGO_KEYS, parseExposureSpec, type ExposureSpecChoice, type FrameSlots, type LogoKey, type LogoOverride, type SlotOverrides, type TextSlot } from '@/lib/slots';
import { resolveStripDesign, stripDesignChoices, type StripDesign } from '@/lib/strip-design';
import { readStripDesigns } from '@/lib/strip-designs-repo';
import { createClient } from '@/lib/supabase/browser';
import { abortPendingUploads, enableUploads } from '@/lib/storage';
import { changePhotoTransform, DEFAULT_TRANSFORM, rotateLeft, rotateRight, toggleFlipX, transformCss, transformedSize, transformKey, type PhotoTransform } from '@/lib/transform';

/** exif: 사진을 넣을 때 읽은 EXIF(없으면 필름 스캔본 — 편집기 값 그대로) */
interface EditorPhoto extends SavePhoto { thumbnail?: string; albumSavedSnapshot?: EditorSnapshot; exif?: PhotoExif }
const emptyPresets: PresetData = { cameras: [], films: [], logos: [] };
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function subscribeToday() { return () => {}; }
function sizeLabel(image: HTMLImageElement, transform: PhotoTransform): string {
  const size = transformedSize(image.naturalWidth, image.naturalHeight, transform);
  return `${size.width.toLocaleString()} × ${size.height.toLocaleString()} px`;
}
function serverToday() { return ''; }

interface PreviewProps {
  image: HTMLImageElement;
  transform: PhotoTransform;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  slots: FrameSlots;
  logos: LogoImages;
  overrides: SlotOverrides;
  hasCameraLogo: boolean;
  hasFilmLogo: boolean;
  onText: (slot: TextSlot, value: string) => void;
  onLogo: (key: LogoKey, value: LogoOverride | undefined) => void;
  onReset: (slot: TextSlot | LogoKey) => void;
  onError: (message: string) => void;
  placeholder?: AlbumPlaceholder | null;
  onLayoutReady?: () => void;
}
function FramePreview({ image, transform, canvasRef, slots, logos, overrides, hasCameraLogo, hasFilmLogo, onText, onLogo, onReset, onError, placeholder, onLayoutReady }: PreviewProps) {
  const [layout, setLayout] = useState<FrameLayout | null>(null);
  const entryStyle = useEntryAnimation('fadeIn');
  // 변환이 바뀌면 부모가 key로 다시 마운트한다(이전 방향 layout이 한 프레임도 남지 않게). 의존성은 값으로.
  const { rotate, flipX } = transform;
  useEffect(() => {
    let cancelled = false;
    async function render() {
      await loadFrameFonts(slots);
      if (cancelled || !canvasRef.current) return;
      const target = canvasRef.current;
      const size = transformedSize(image.naturalWidth, image.naturalHeight, { rotate, flipX });
      const dimensions = calculateLayout(size.width, size.height);
      const scale = Math.min(1, 1400 / dimensions.width, 1400 / dimensions.height);
      target.width = Math.max(1, Math.round(dimensions.width * scale));
      target.height = Math.max(1, Math.round(dimensions.height * scale));
      const context = target.getContext('2d');
      if (!context) throw new Error('미리보기를 그릴 수 없습니다.');
      setLayout(drawFrame(context, image, slots, logos, scale, false, { rotate, flipX }));
      onLayoutReady?.();
    }
    render().catch(() => { if (!cancelled) onError('미리보기를 그릴 수 없습니다. 글꼴과 이미지를 확인해 주세요.'); });
    return () => { cancelled = true; };
  }, [canvasRef, image, rotate, flipX, slots, logos, onError, onLayoutReady]);
  const size = transformedSize(image.naturalWidth, image.naturalHeight, transform);
  const dimensions = calculateLayout(size.width, size.height);
  return <VStack className="frame-preview" xstyle={layout ? entryStyle ?? undefined : undefined} style={{ width: `min(100%, calc(var(--preview-max-height, 700px) * ${dimensions.width / dimensions.height}))`, visibility: layout || placeholder ? 'visible' : 'hidden' }}>
    {!layout && placeholder && <AlbumLoadingPreview placeholder={placeholder} />}
    <canvas className="frame-canvas" ref={canvasRef} role="img" aria-label="사진과 캡션 띠 미리보기" style={{ display: layout ? 'block' : 'none' }} />
    {layout && <StripEditor layout={layout} slots={slots} overrides={overrides} hasCameraLogo={hasCameraLogo} hasFilmLogo={hasFilmLogo} onText={onText} onLogo={onLogo} onReset={onReset} />}
  </VStack>;
}

// profileMode: 프로필 필름/디지털 — digital이면 필름 선택을 숨기고 새 편집을 디지털 띠 구성으로 시작한다
function Editor({ onSignOut, initialAlbum, initialView, defaultPhotographer, homeHref, profileMode }: { onSignOut: () => void; initialAlbum: OwnerInitialAlbum | null; initialView: AlbumViewMode; defaultPhotographer: string; homeHref: string; profileMode: ProfileMode }) {
  const digital = profileMode === 'digital';
  const [presets, setPresets] = useState<PresetData>(emptyPresets);
  const [failedLogoIds, setFailedLogoIds] = useState<string[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsError, setPresetsError] = useState('');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [cameraId, setCameraId] = useState('none');
  const [filmId, setFilmId] = useState('none');
  const today = useSyncExternalStore(subscribeToday, localToday, serverToday);
  const [selectedDate, setDate] = useState<string | null>(null);
  const date = selectedDate ?? today;
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [shutter, setShutter] = useState('');
  const [photographer, setPhotographer] = useState(defaultPhotographer);
  const [overrides, setOverrides] = useState<SlotOverrides>(() => initialSlotOverrides(profileMode));
  // 이번 편집에서 손으로 고친 칸 — 고친 칸은 모든 장에 공통, 안 고친 칸은 장마다 EXIF(있으면)
  const [touched, setTouched] = useState<ReadonlySet<TouchedField>>(() => new Set());
  const touchedRef = useRef<ReadonlySet<TouchedField>>(touched);
  const [cameraPrefill, setCameraPrefill] = useState<CameraPrefill | null>(null);
  const [exifReading, setExifReading] = useState(false);
  const [presetsSession, setPresetsSession] = useState(0);
  const [photos, setPhotos] = useState<EditorPhoto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ id: string; image: HTMLImageElement; name: string; original: Blob } | null>(null);
  const photosRef = useRef<EditorPhoto[]>([]);
  const thumbnailUrls = useRef(new Map<string, string>());
  const thumbnailGeneration = useRef(0);
  const thumbnailWork = useRef<Promise<void>>(Promise.resolve());
  const batchSaved = useRef(new Map<string, { id: string; kind: 'insert' | 'update' }>());
  const [photoLoading, setPhotoLoading] = useState(false);
  const [loadedLogos, setLoadedLogos] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map());
  const [myDesigns, setMyDesigns] = useState<StripDesign[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [savePreview, setSavePreview] = useState<{ src: string; width: string; name: string; dimensions: string } | null>(null);
  const [albumBusy, setAlbumBusy] = useState(false);
  // EXIF를 읽는 동안 저장이 시작됐는지 await 뒤에 다시 확인하려고 최신 값을 둔다
  const albumBusyRef = useRef(false);
  const saveOpenRef = useRef(false);
  useEffect(() => { albumBusyRef.current = albumBusy; saveOpenRef.current = saveOpen; }, [albumBusy, saveOpen]);
  const [albumOpening, setAlbumOpening] = useState(false);
  const [albumPlaceholder, setAlbumPlaceholder] = useState<AlbumPlaceholder | null>(null);
  // 원본 미리보기가 처음 그려지면 대기 화면(로딩 효과)은 더 쓰지 않는다(다시 열 때 옛 대기 화면이 보이지 않게)
  const clearAlbumPlaceholder = useCallback(() => setAlbumPlaceholder(null), []);
  const [albumChanges, setAlbumChanges] = useState<AlbumGridChange[]>([]);
  const [pendingOpenId, setPendingOpenId] = useState<string | null>(null);
  const [pendingClose, setPendingClose] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ label: string; percent?: number; done?: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const previewCanvas = useRef<HTMLCanvasElement>(null);
  const progressTimer = useRef<number | undefined>(undefined);
  const photoSequence = useRef(0);
  const savedSnapshot = useRef<EditorSnapshot | null>(null);
  const pendingOpenDecision = useRef<((open: boolean) => void) | null>(null);
  const changeSequence = useRef(0);
  const toast = useToast();
  const film = presets.films.find((item) => item.id === filmId);
  // 편집기 공통 값. 장마다 저장·렌더하는 값은 이 공통 값에 그 장의 EXIF를 합친 것(photoInputs)
  const commonInputs: AlbumInputs = { date, cameraId, filmId, iso, aperture, shutter, photographer, overrides };
  const selectedExif = photos.find((item) => item.id === selectedId)?.exif;
  // 입력 칸과 미리보기는 지금 선택된 장의 값
  const shown = useMemo(() => photoInputs({ date, cameraId, filmId, iso, aperture, shutter, photographer, overrides }, touched, selectedExif, presets.cameras), [date, cameraId, filmId, iso, aperture, shutter, photographer, overrides, touched, selectedExif, presets.cameras]);
  // 카메라도 장마다(손으로 고르지 않았으면 그 장의 EXIF와 맞는 프리셋) — 입력 칸은 선택된 장의 카메라
  const camera = presets.cameras.find((item) => item.id === shown.cameraId);
  const slots = useMemo(() => deriveSlots({ ...shown, camera, film }, shown.overrides), [shown, camera, film]);
  // 로고 칸이 둘이면 두 로고를 모두 불러온다
  const logoIdsKey = [...new Set(LOGO_KEYS.flatMap((key) => { const slot = slots[key]; return slot?.kind === 'image' ? [slot.logoId] : []; }))].join('\n');
  const logoIds = useMemo(() => logoIdsKey ? logoIdsKey.split('\n') : [], [logoIdsKey]);
  const activeLogos = useMemo<LogoImages>(() => new Map(logoIds.flatMap((id) => { const image = loadedLogos.get(id); return image ? [[id, image] as const] : []; })), [logoIds, loadedLogos]);
  const design = resolveStripDesign(overrides);
  // 띠 구성 선택지: 내장 디자인 + 내 디자인(스냅숏이 최신본과 다르면 저장된 버전·최신본 둘 다, 지워진 프리셋의 스냅숏도)
  const designChoices = stripDesignChoices(design, myDesigns, profileMode);
  function inputsFor(item: { exif?: PhotoExif } | undefined): AlbumInputs { return photoInputs(commonInputs, touched, item?.exif, presets.cameras); }
  function slotsFor(item: { exif?: PhotoExif } | undefined): FrameSlots {
    const photoValues = inputsFor(item);
    return deriveSlots({ ...photoValues, camera: presets.cameras.find((entry) => entry.id === photoValues.cameraId), film }, photoValues.overrides);
  }
  // 묶음 비교는 공통 값 기준 — 장별 EXIF는 원본에 딸려 있어 원본 비교로 충분하고, 고친 칸 중 EXIF를 덮는 칸만 덧붙인다
  function batchSnapshotOf(items: readonly EditorPhoto[]): EditorSnapshot {
    const base = editorBatchSnapshot(items.map((item) => item.original), commonInputs, items.length ? slotsFor(items[0]) : slots, items.map((item) => item.transform));
    const exifKey = touchedExifKey(touched, items.map((item) => item.exif));
    return exifKey ? { ...base, inputs: `${base.inputs}|${exifKey}` } : base;
  }
  const currentSnapshot = batchSnapshotOf(photos);
  // 방향 변환은 장마다 따로 — 지금 선택된 장의 값
  const selectedTransform = photos.find((item) => item.id === selectedId)?.transform ?? DEFAULT_TRANSFORM;
  const albumPhotoId = photos.length === 1 ? photos[0].albumId : null;
  const savePhotos = photos.map((item) => ({ ...item, albumSaved: isAlbumPhotoCurrent(item, inputsFor(item), slotsFor(item)) }));
  // 선택된 장의 EXIF 카메라와 같은 프리셋이 없으면 만들기를 제안한다(자동으로 만들지 않음)
  const cameraSuggestion: CameraPrefill | null = !presetsLoading && !touched.has('camera') && selectedExif?.make && selectedExif.model && !matchCameraPreset(presets.cameras, selectedExif)
    ? { brand: selectedExif.make, model: selectedExif.model, lens: selectedExif.lens ?? '' } : null;
  const handleAlbumChange = useCallback((sequence: number) => setAlbumChanges((previous) => previous.filter((change) => change.sequence !== sequence)), []);

  useEffect(() => {
    let cancelled = false;
    readPresets().then((data) => { if (!cancelled) { setPresets(data); setFailedLogoIds(data.failedLogoIds); setPresetsLoading(false); } }).catch(() => { if (!cancelled) { setPresetsError('프리셋을 불러오지 못했습니다.'); setPresetsLoading(false); } });
    // 내 디자인을 못 읽어도 내장 디자인으로 계속 쓴다
    readStripDesigns().then((designs) => { if (!cancelled) setMyDesigns(designs); }).catch(() => { if (!cancelled) setMyDesigns([]); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    enableUploads();
    const urls = thumbnailUrls.current;
    return () => { abortPendingUploads(); window.clearTimeout(progressTimer.current); pendingOpenDecision.current?.(false); pendingOpenDecision.current = null; thumbnailGeneration.current += 1; for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    for (const logo of presets.logos.filter((item) => logoIds.includes(item.id))) {
      loadLogo(logo.blob).then((image) => { if (!cancelled) setLoadedLogos((previous) => previous.get(logo.id) === image ? previous : new Map(previous).set(logo.id, image)); }).catch(() => { if (!cancelled) setMessage('저장된 로고 이미지를 읽을 수 없습니다.'); });
    }
    return () => { cancelled = true; };
  }, [logoIds, presets.logos]);
  useEffect(() => {
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => { window.removeEventListener('dragover', preventFileNavigation); window.removeEventListener('drop', preventFileNavigation); };
  }, []);

  const selectedOriginal = photos.find((item) => item.id === selectedId)?.original;
  const selectedName = photos.find((item) => item.id === selectedId)?.name;
  useEffect(() => {
    if (!editorOpen || saveOpen || !selectedOriginal || !selectedId) return;
    let cancelled = false;
    const controller = new AbortController();
    let decoded: HTMLImageElement | null = null;
    void loadImage(selectedOriginal, controller.signal).then((image) => {
      if (cancelled) { image.removeAttribute('src'); return; }
      decoded = image;
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty image');
      setPhoto({ id: selectedId, image, original: selectedOriginal, name: selectedName ?? '' });
    }).catch(() => { if (!cancelled) setMessage('사진을 읽을 수 없습니다. 다른 파일을 선택해 주세요.'); })
      .finally(() => { if (!cancelled) setPhotoLoading(false); });
    return () => { cancelled = true; controller.abort(); decoded?.removeAttribute('src'); };
  }, [editorOpen, saveOpen, selectedId, selectedName, selectedOriginal]);

  function startThumbnails(items: EditorPhoto[]) {
    const generation = ++thumbnailGeneration.current;
    if (items.length < 2) return;
    const previous = thumbnailWork.current;
    thumbnailWork.current = (async () => {
      await previous;
      for (const item of items) {
        if (generation !== thumbnailGeneration.current) return;
        if (thumbnailUrls.current.has(item.id)) continue;
        try {
          const url = await createPreviewThumbnail(item.original);
          if (generation !== thumbnailGeneration.current || !photosRef.current.some((photo) => photo.id === item.id)) { URL.revokeObjectURL(url); continue; }
          thumbnailUrls.current.set(item.id, url);
          photosRef.current = photosRef.current.map((photo) => photo.id === item.id ? { ...photo, thumbnail: url } : photo);
          setPhotos(photosRef.current);
        } catch { if (generation === thumbnailGeneration.current) setMessage('일부 썸네일을 만들지 못했습니다.'); }
      }
    })();
  }
  function replacePhotos(items: EditorPhoto[]) {
    thumbnailGeneration.current += 1;
    for (const url of thumbnailUrls.current.values()) URL.revokeObjectURL(url);
    thumbnailUrls.current.clear();
    photosRef.current = items; setPhotos(items); setSelectedId(items[0]?.id ?? null);
    setPhoto(null);
    startThumbnails(items);
  }
  function selectPhoto(id: string) {
    if (id === selectedId) return;
    photo?.image.removeAttribute('src'); setPhoto(null); setPhotoLoading(true); setSelectedId(id);
  }
  function removePhoto(id: string) {
    let remaining = photosRef.current.filter((item) => item.id !== id);
    const url = thumbnailUrls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    thumbnailUrls.current.delete(id);
    if (remaining.length < 2) {
      thumbnailGeneration.current += 1;
      for (const unused of thumbnailUrls.current.values()) URL.revokeObjectURL(unused);
      thumbnailUrls.current.clear();
      remaining = remaining.map((item) => ({ ...item, thumbnail: undefined }));
    }
    photosRef.current = remaining; setPhotos(remaining);
    if (selectedId === id) { photo?.image.removeAttribute('src'); setPhoto(null); setPhotoLoading(remaining.length > 0); setSelectedId(remaining[0]?.id ?? null); }
    if (!remaining.length) setPhotoLoading(false);
  }

  function changeTransform(change: (transform: PhotoTransform) => PhotoTransform) {
    if (!selectedId) return;
    photosRef.current = changePhotoTransform(photosRef.current, selectedId, change);
    setPhotos(photosRef.current);
  }

  function touch(field: TouchedField) {
    if (touchedRef.current.has(field)) return;
    touchedRef.current = new Set([...touchedRef.current, field]);
    setTouched(touchedRef.current);
  }
  function clearTouched() { touchedRef.current = new Set(); setTouched(touchedRef.current); }
  function updatePresets(data: PresetData) {
    setPresets(data); setPresetsError('');
    setFailedLogoIds('failedLogoIds' in data && Array.isArray(data.failedLogoIds) ? data.failedLogoIds.filter((id): id is string => typeof id === 'string') : []);
    setCameraId((id) => id === 'none' || data.cameras.some((item) => item.id === id) ? id : 'none');
    setFilmId((id) => id === 'none' || data.films.some((item) => item.id === id) ? id : 'none');
    // 백업 복원으로 내 디자인이 바뀌었을 수 있다
    readStripDesigns().then(setMyDesigns).catch(() => {});
  }
  function resetEditor() {
    photoSequence.current += 1;
    photo?.image.removeAttribute('src'); replacePhotos([]); setPhotoLoading(false); savedSnapshot.current = null; batchSaved.current.clear();
    setDate(null); setCameraId('none'); setFilmId('none'); setIso(''); setAperture(''); setShutter('');
    setPhotographer(defaultPhotographer); setOverrides(initialSlotOverrides(profileMode)); clearTouched(); setExifReading(false); setLoadedLogos(new Map()); setDragging(false); setMessage('');
    setSaveOpen(false); setSavePreview(null); setAlbumPlaceholder(null); setPresetsOpen(false);
  }
  function openNewEditor() {
    resetEditor();
    const defaults: AlbumInputs = { date: localToday(), cameraId: 'none', filmId: 'none', iso: '', aperture: '', shutter: '', photographer: defaultPhotographer, overrides: initialSlotOverrides(profileMode) };
    savedSnapshot.current = editorBatchSnapshot([], defaults, deriveSlots(defaults, defaults.overrides));
    setEditorOpen(true);
  }
  function closeEditor() { setEditorOpen(false); resetEditor(); }
  function requestCloseEditor() {
    if (albumBusy || albumOpening || saveOpen || presetsOpen) return;
    if (hasUnsavedEdits(currentSnapshot, savedSnapshot.current)) { setPendingClose(true); return; }
    closeEditor();
  }
  async function openAlbumPhoto(item: AlbumItem) {
    const sequence = ++photoSequence.current;
    const wasOpen = editorOpen;
    setAlbumPlaceholder({ id: item.id, width: item.thumbnail_width, height: item.thumbnail_height, glow: item.glow, placeholder: item.placeholder });
    setEditorOpen(true); setAlbumOpening(true); setPhotoLoading(true);
    try {
      const loaded = await loadAlbumPhoto(item.id);
      if (sequence !== photoSequence.current) return;
      loaded.image.removeAttribute('src');
      const openedSlots = deriveSlots({ ...loaded.inputs, camera: presets.cameras.find((item) => item.id === loaded.inputs.cameraId), film: presets.films.find((item) => item.id === loaded.inputs.filmId) }, loaded.inputs.overrides);
      const opened = openedAlbumState(loaded.original, loaded.inputs, openedSlots);
      replacePhotos([{ id: crypto.randomUUID(), original: loaded.original, name: loaded.name, albumId: loaded.id, albumPublic: loaded.isPublic, newId: crypto.randomUUID(), transform: opened.transform, albumSavedSnapshot: opened.albumSavedSnapshot }]); setPhotoLoading(true);
      batchSaved.current.clear();
      setDate(loaded.inputs.date); setCameraId(loaded.inputs.cameraId); setFilmId(loaded.inputs.filmId);
      setIso(loaded.inputs.iso); setAperture(loaded.inputs.aperture); setShutter(loaded.inputs.shutter);
      setPhotographer(loaded.inputs.photographer); setOverrides(opened.commonInputs.overrides); clearTouched(); setMessage('');
      savedSnapshot.current = opened.savedSnapshot;
      setEditorOpen(true);
    } catch (error) {
      if (sequence === photoSequence.current) { setAlbumPlaceholder(null); setPhotoLoading(false); if (!wasOpen) setEditorOpen(false); throw error; }
    } finally { if (sequence === photoSequence.current) setAlbumOpening(false); }
  }
  function decideOpen(open: boolean) {
    setPendingOpenId(null);
    pendingOpenDecision.current?.(open);
    pendingOpenDecision.current = null;
  }
  async function requestOpenAlbum(item: AlbumItem) {
    if (editorOpen && hasUnsavedEdits(currentSnapshot, savedSnapshot.current)) {
      const confirmed = await new Promise<boolean>((resolve) => { pendingOpenDecision.current = resolve; setPendingOpenId(item.id); });
      if (!confirmed) return;
    }
    await openAlbumPhoto(item);
  }
  function finishProgress(label: string) {
    window.clearTimeout(progressTimer.current);
    setSaveProgress({ label, percent: 100, done: true });
    progressTimer.current = window.setTimeout(() => setSaveProgress(null), 5000);
  }
  async function choosePhotos(files: File[]) {
    if (!files.length || albumBusy || saveOpen) return;
    if (files.some((file) => !['image/jpeg', 'image/png'].includes(file.type))) { setMessage('JPG 또는 PNG 사진을 선택해 주세요.'); return; }
    if (albumPhotoId && hasUnsavedEdits(currentSnapshot, savedSnapshot.current)) {
      const confirmed = await new Promise<boolean>((resolve) => { pendingOpenDecision.current = resolve; setPendingOpenId('replacement'); });
      if (!confirmed) return;
    }
    const sequence = ++photoSequence.current;
    // EXIF는 브라우저 안에서만 읽는다(읽는 동안 편집기 조작을 막는다). 없는 사진(필름 스캔본)은 undefined라 편집기 값이 그대로 쓰인다
    // 보이는 사진이 없으면 빈 화면의 로딩 표시를, 있으면 사진 정보 줄의 로딩 표시를 띄운다
    const hadPhoto = Boolean(photo);
    setExifReading(true); if (!hadPhoto) setPhotoLoading(true);
    let exifs: Awaited<ReturnType<typeof readPhotosExif>>;
    try { exifs = await readPhotosExif(files); }
    finally { if (sequence === photoSequence.current) setExifReading(false); }
    if (sequence !== photoSequence.current) return;
    if (albumBusyRef.current || saveOpenRef.current) { if (!hadPhoto && !photosRef.current.length) setPhotoLoading(false); return; }
    setAlbumPlaceholder(null);
    photo?.image.removeAttribute('src');
    const selected = files.map((file, index) => ({ id: crypto.randomUUID(), original: file, name: file.name, albumId: null, newId: crypto.randomUUID(), exif: exifs[index] }));
    replacePhotos(selected); setPhotoLoading(true); batchSaved.current.clear(); setMessage('');
    // 이전 사진의 기종·렌즈·필름 시뮬레이션은 새 사진에 남기지 않는다
    setOverrides(withoutExifText);
    // EXIF 사진 묶음이면 장마다 자기 EXIF·카메라를 쓰도록 '고침'과 고른 카메라를 지운다(필름 스캔본 묶음은 그대로 이어 쓴다)
    const nextTouched = touchedForNewBatch(touchedRef.current, exifs);
    if (nextTouched !== touchedRef.current) { touchedRef.current = nextTouched; setTouched(nextTouched); setCameraId('none'); }
  }
  function openCameraPreset(prefill: CameraPrefill) {
    setCameraPrefill(prefill); setPresetsSession((value) => value + 1); setPresetsOpen(true);
  }
  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault(); setDragging(false); void choosePhotos(Array.from(event.dataTransfer.files));
  }
  function chooseFilm(id: string) {
    setFilmId(id);
    const selected = presets.films.find((item) => item.id === id);
    // 필름을 고르면 ISO도 손으로 정한 값으로 본다(EXIF ISO보다 우선)
    if (selected) { setIso(String(selected.iso)); touch('iso'); }
  }
  function resetSlot(key: TextSlot | LogoKey) {
    setOverrides((previous) => { const next = { ...previous }; delete next[key]; return next; });
  }
  // 자동 노출 카메라의 스펙 체크 — 둘 다 켬(기본값)이면 overrides에서 키를 뺀다
  function setExposureSpec(key: keyof ExposureSpecChoice, value: boolean) {
    setOverrides((previous) => {
      const spec = { ...parseExposureSpec(previous.exposureSpec), [key]: value };
      const next = { ...previous };
      if (isDefaultExposureSpec(spec)) delete next.exposureSpec; else next.exposureSpec = spec;
      return next;
    });
  }
  function setLogo(key: LogoKey, logo: LogoOverride | undefined) {
    setOverrides((previous) => { const next = { ...previous }; if (logo) next[key] = logo; else delete next[key]; return next; });
  }
  async function prepareSave(item: SavePhoto): Promise<PreparedSave> {
    await thumbnailWork.current;
    const logos = new Map<string, HTMLImageElement>();
    // 장마다 카메라가 다를 수 있어 그 장의 띠에 필요한 로고를 불러온다
    const source = photosRef.current.find((photo) => photo.id === item.id);
    if (!source) throw new Error('사진을 찾을 수 없습니다.');
    const itemSlots = slotsFor(source);
    const itemLogoIds = [...new Set(LOGO_KEYS.flatMap((key) => { const slot = itemSlots[key]; return slot?.kind === 'image' ? [slot.logoId] : []; }))];
    for (const id of itemLogoIds) {
      const stored = selectedLogoOrThrow(id, presets, failedLogoIds);
      if (stored) logos.set(id, await loadLogo(stored.blob));
    }
    // 장마다 자기 EXIF(고친 칸은 공통 값)로 렌더한다
    return prepareAlbumPhoto(item, withPhotoTransform(inputsFor(source), item.transform), itemSlots, logos);
  }
  async function saveToAlbum(prepared: PreparedSave, isPublic: boolean) {
    const { photo: item, images } = prepared;
    setAlbumBusy(true);
    window.clearTimeout(progressTimer.current);
    setSaveProgress({ label: `${item.name} · 앨범에 저장 중` });
    try {
      const result = await saveAlbumPhoto({
        id: item.albumId, newId: item.albumId ? undefined : item.newId,
        original: item.original, originalFilename: item.name, originalWidth: prepared.width, originalHeight: prepared.height, images,
        inputs: prepared.inputs, isPublic,
      }, (progress) => {
        const labels = { original: '원본 업로드', rendered: '완성본 업로드', thumbnail: '썸네일 업로드', database: '앨범에 저장 중' };
        setSaveProgress({ label: `${item.name} · ${labels[progress.stage]}`, percent: progress.percent });
      });
      const kind = item.albumId ? 'update' : 'insert';
      const change = albumSaveChange(photosRef.current, batchSaved.current, item.id, result.id, kind, ++changeSequence.current);
      batchSaved.current.set(item.id, { id: result.id, kind });
      // 이 장에 실제로 저장된 공개 값을 기억해 팝오버를 닫았다 열어도 맞는 값에서 시작한다
      photosRef.current = markAlbumPhotoSaved(photosRef.current, item.id, result.id, prepared.snapshot).map((photo) => photo.id === item.id ? { ...photo, albumPublic: isPublic } : photo);
      setPhotos(photosRef.current);
      if (photosRef.current.every((photo) => isAlbumPhotoCurrent(photo, inputsFor(photo), slotsFor(photo)))) savedSnapshot.current = batchSnapshotOf(photosRef.current);
      setAlbumChanges((previous) => [...previous, change]);
      if (result.cleanupFailed) toast({ body: '앨범에 저장했지만 이전 이미지를 정리하지 못했습니다.', uniqueID: 'album-save' });
      return result.id;
    } catch (error) {
      // 실패한 장의 진행률이 남지 않게 지운다(실패 원인은 팝오버 목록에 표시)
      setSaveProgress(null);
      throw error;
    } finally { setAlbumBusy(false); }
  }
  // 편집 내용은 그대로고 공개 여부만 바뀐 기존 사진 — is_public만 갱신해 앨범 순서를 유지한다
  async function updateAlbumPublic(photoId: string, albumId: string, isPublic: boolean) {
    // 실패하면 늦게 커밋됐을 수 있어 이 장의 저장된 공개 값을 '모름'으로 둔다(다시 열면 갱신 대상)
    const remember = (value: boolean | undefined) => {
      photosRef.current = photosRef.current.map((photo) => photo.id === photoId ? { ...photo, albumPublic: value } : photo);
      setPhotos(photosRef.current);
    };
    try { await updateAlbumPhotoPublic(albumId, isPublic); }
    catch (error) { remember(undefined); throw error; }
    remember(isPublic);
    setAlbumChanges((previous) => [...previous, { id: albumId, kind: 'update', sequence: ++changeSequence.current }]);
  }
  function saveOpenChange(open: boolean) {
    if (open) {
      thumbnailGeneration.current += 1;
      const canvas = previewCanvas.current;
      if (canvas && photo) {
        try { setSavePreview({ src: canvas.toDataURL('image/jpeg', 0.8), width: canvas.parentElement?.style.width || '100%', name: photo.name, dimensions: sizeLabel(photo.image, selectedTransform) }); }
        catch { setSavePreview(null); }
      }
      photo?.image.removeAttribute('src'); setPhoto(null); setMessage('');
    } else {
      setSavePreview(null); setSaveProgress(null);
      setPhotoLoading(photosRef.current.length > 0);
      startThumbnails(photosRef.current);
    }
    setSaveOpen(open);
  }
  function finishAlbumSave() {
    toast({ body: '앨범에 저장했습니다.', uniqueID: 'album-save' });
    finishProgress('앨범에 저장했습니다.');
    closeEditor();
  }

  return <VStack className="app-shell">
    <Header homeHref={homeHref} onSignOut={onSignOut} onOpenPresets={() => setPresetsOpen(true)} presetsDisabled={albumBusy || albumOpening} />
    <VStack as="main" className="workspace">
      <Heading level={1} className="visually-hidden">앨범</Heading>
      <AlbumGrid initialPage={initialAlbum} initialView={initialView} cameras={presets.cameras} films={presets.films} disabled={albumBusy || albumOpening || presetsLoading} createDisabled={albumBusy || albumOpening} changes={albumChanges} onChangeHandled={handleAlbumChange} onCreate={openNewEditor} onOpen={requestOpenAlbum} onDeleted={(id) => { if (photosRef.current.some((item) => item.albumId === id)) { photosRef.current = photosRef.current.map((item) => item.albumId === id ? { ...item, albumId: null, albumPublic: undefined, albumSavedSnapshot: undefined } : item); setPhotos(photosRef.current); savedSnapshot.current = null; } }} />
    </VStack>
    <Dialog className="editor-dialog" isOpen={editorOpen} onOpenChange={(open) => { if (!open) requestCloseEditor(); }} width="min(1400px, 96dvw)" maxHeight="var(--editor-dialog-height)" style={{ width: 'var(--editor-dialog-width)', maxWidth: 'var(--editor-dialog-width)', height: 'var(--editor-dialog-fixed-height, fit-content)', maxHeight: 'var(--editor-dialog-height)' }} purpose="info">
      <DialogHeader title="편집기" onOpenChange={(open) => { if (!open) requestCloseEditor(); }} />
      <div className="editor-dialog-content">
      <VStack role="status" aria-live="polite">{(message || presetsError) && <Banner status="error" title={message || presetsError} container="section" />}{!message && !presetsError && logoIds.some((id) => failedLogoIds.includes(id)) && <Banner status="warning" title="로고를 불러오지 못했습니다. 새로고침해 주세요." container="section" />}</VStack>
      {(albumOpening || Boolean(albumPlaceholder && photoLoading)) && <span role="status" className="visually-hidden">사진 불러오는 중...</span>}
      <div inert={saveOpen || albumBusy || albumOpening || exifReading || Boolean(albumPlaceholder && photoLoading)}>
      <FileInput label="사진 선택" isLabelHidden isMultiple ref={fileInput} value={null} accept="image/jpeg,image/png" isDisabled={albumBusy || exifReading} onChange={(files) => { void choosePhotos(Array.isArray(files) ? files : files ? [files] : []); }} containerClassName="file-picker-control" />
      <Grid className="editor-grid">
        <VStack as="section" className="preview-column" aria-label="미리보기">
          <HStack className={`preview-stage ${dragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={onDrop}>
            {albumOpening && albumPlaceholder ? <AlbumLoadingPreview placeholder={albumPlaceholder} /> : photo && photo.id === selectedId ? <FramePreview key={`${photo.id}:${transformKey(selectedTransform)}`} image={photo.image} transform={selectedTransform} canvasRef={previewCanvas} slots={slots} logos={activeLogos} overrides={overrides} hasCameraLogo={Boolean(camera?.logoId)} hasFilmLogo={Boolean(film?.logoId)} onText={(key, value) => setOverrides((previous) => ({ ...previous, [key]: value }))} onLogo={setLogo} onReset={resetSlot} onError={setMessage} placeholder={albumPlaceholder} onLayoutReady={clearAlbumPlaceholder} /> : albumPlaceholder && photoLoading ? <AlbumLoadingPreview placeholder={albumPlaceholder} /> : saveOpen && savePreview ? <div className="frame-preview" style={{ width: savePreview.width }}><img className="frame-canvas" src={savePreview.src} alt="사진과 캡션 띠 미리보기" /></div> : <HStack className="empty-state"><HStack className="empty-art" aria-hidden="true" /><VStack className="empty-copy" hAlign="start">{photoLoading ? <Spinner size="sm" label="사진 불러오는 중..." /> : <ActionButton label="사진 선택" variant="primary" size="lg" isDisabled={albumBusy} onClick={() => fileInput.current?.click()} />}</VStack></HStack>}
          </HStack>
          <HStack className="photo-meta"><Text type="supporting">{photo ? photo.name : savePreview?.name ?? ''}</Text><HStack className="photo-meta-end" gap={3} align="center">{exifReading && photo && <Spinner size="sm" label="사진 정보 읽는 중..." />}<Text type="supporting">{photo ? sizeLabel(photo.image, selectedTransform) : savePreview?.dimensions ?? ''}</Text>
            <HStack gap={0.5}>
              <IconButton label="왼쪽으로 회전" tooltip="왼쪽으로 회전" size="sm" variant="ghost" isDisabled={!photo || albumBusy || saveOpen} icon={<Icon icon={ArrowUturnLeftIcon} />} onClick={() => changeTransform(rotateLeft)} />
              <IconButton label="오른쪽으로 회전" tooltip="오른쪽으로 회전" size="sm" variant="ghost" isDisabled={!photo || albumBusy || saveOpen} icon={<Icon icon={ArrowUturnRightIcon} />} onClick={() => changeTransform(rotateRight)} />
              <IconButton label="좌우 반전" tooltip="좌우 반전" size="sm" variant="ghost" isDisabled={!photo || albumBusy || saveOpen} icon={<Icon icon={ArrowsRightLeftIcon} />} onClick={() => changeTransform(toggleFlipX)} />
            </HStack></HStack></HStack>
          {photos.length > 1 && <div className="photo-strip" role="group" aria-label="사진 목록">{photos.map((item, index) => <div className="photo-strip-item" key={item.id}>
            <button type="button" className="photo-strip-select" aria-label={`${index + 1}번 사진 ${item.name}`} aria-pressed={item.id === selectedId} onClick={() => selectPhoto(item.id)}>{item.thumbnail ? <img src={item.thumbnail} alt="" style={{ transform: transformCss(item.transform) }} /> : <span>{index + 1}</span>}</button>
            <button type="button" className="photo-strip-remove" aria-label={`${index + 1}번 사진 ${item.name} 빼기`} onClick={() => removePhoto(item.id)}>빼기</button>
          </div>)}</div>}
          {photos.length > 0 && <HStack className="preview-actions"><ActionButton label="다른 사진 선택" isDisabled={albumBusy} onClick={() => fileInput.current?.click()} /></HStack>}
        </VStack>
        <VStack as="aside" className="editor-panel" aria-label="촬영 정보">
          <HStack className="preset-open"><ActionButton label="프리셋" isDisabled={albumBusy || albumOpening} icon={<Icon icon={AdjustmentsHorizontalIcon} />} onClick={() => setPresetsOpen(true)} /></HStack>
          <FormLayout className="form-stack">
            <FloatingField hasValue><Selector size="lg" label="띠 구성" value={design.id} onChange={(value) => { const selected = designChoices.find((item) => item.value === value); if (selected) setOverrides((previous) => changeStripDesign(previous, selected.design)); }} options={designChoices.map(({ value, label }) => ({ value, label }))} /></FloatingField>
            <FloatingField hasValue={Boolean(shown.date)} isDate><DateInput size="lg" label="촬영 날짜" value={(shown.date || undefined) as ISODateString | undefined} onChange={(value) => { setDate(value ?? ''); touch('date'); }} hasClear /></FloatingField>
            <FloatingField hasValue={shown.cameraId !== 'none'}><Selector size="lg" label="카메라" isDisabled={presetsLoading} isLoading={presetsLoading} value={shown.cameraId} onChange={(value) => { setCameraId(value); touch('camera'); }} options={[{ value: 'none', label: '선택 안 함' }, ...presets.cameras.map((item) => ({ value: item.id, label: `${item.brand} ${item.model}` }))]} /></FloatingField>
            {cameraSuggestion && <HStack><ActionButton label="이 카메라로 프리셋 만들기" size="sm" variant="ghost" isDisabled={albumBusy || albumOpening} onClick={() => openCameraPreset(cameraSuggestion)} /></HStack>}
            {/* 디지털 모드는 필름 프리셋을 고르지 않는다 — 필름 자리는 EXIF 필름 시뮬레이션이나 띠에서 직접 고친 글자 */}
            {!digital && <FloatingField hasValue={filmId !== 'none'}><Selector size="lg" label="필름" isDisabled={presetsLoading} isLoading={presetsLoading} value={filmId} onChange={chooseFilm} options={[{ value: 'none', label: '선택 안 함' }, ...presets.films.map((item) => ({ value: item.id, label: `${item.brand} ${item.name} · ISO ${item.iso}` }))]} /></FloatingField>}
            <FloatingField hasValue={Boolean(shown.iso)}><TextInput size="lg" label="ISO" value={shown.iso} onChange={(value) => { setIso(value); touch('iso'); }} inputMode="numeric" placeholder="예: 100" /></FloatingField>
            {camera?.autoExposure
              ? <Grid className="form-row exposure-spec-row">{(['aperture', 'shutter'] as const).map((key) => {
                  // 프리셋 스펙이 비면 체크를 끈 채 비활성
                  const hasSpec = Boolean((key === 'aperture' ? camera.apertureSpec : camera.shutterSpec)?.trim());
                  return <CheckboxInput key={key} label={key === 'aperture' ? '조리개 스펙' : '셔터 스펙'} value={hasSpec && parseExposureSpec(overrides.exposureSpec)[key]} isDisabled={!hasSpec} disabledMessage="프리셋에 스펙이 없습니다" onChange={(value) => setExposureSpec(key, value)} />;
                })}</Grid>
              : <Grid className="form-row"><FloatingField hasValue={Boolean(shown.aperture)}><TextInput size="lg" label="조리개" value={shown.aperture} onChange={(value) => { setAperture(value); touch('aperture'); }} placeholder="예: F5.6" /></FloatingField><FloatingField hasValue={Boolean(shown.shutter)}><TextInput size="lg" label="셔터" value={shown.shutter} onChange={(value) => { setShutter(value); touch('shutter'); }} placeholder="예: 1/500" /></FloatingField></Grid>}
            <FloatingField hasValue={Boolean(photographer)}><TextInput size="lg" label="촬영자 이름" value={photographer} onChange={setPhotographer} /></FloatingField>
          </FormLayout>
        </VStack>
      </Grid>
      </div>
      <HStack className="export-bar"><SavePopover disabled={!photo || photoLoading || albumOpening || presetsLoading || exifReading} photos={savePhotos} overwrite={photos.length > 0 && photos.every((item) => Boolean(item.albumId))} publicAvailable={publicColumnAvailable()} prepare={prepareSave} upload={saveToAlbum} updatePublic={updateAlbumPublic} onOpenChange={saveOpenChange} onAlbumComplete={finishAlbumSave} onError={(error) => setMessage(error == null ? '' : describeError(error, '저장하지 못했습니다. 다시 시도해 주세요.'))} /></HStack>
      </div>
      {editorOpen && saveProgress && <div className="album-save-progress" role="status" aria-live="polite"><ProgressBar label={saveProgress.label} value={saveProgress.percent} hasValueLabel={!saveProgress.done && saveProgress.percent !== undefined} isIndeterminate={saveProgress.percent === undefined} variant={saveProgress.done ? 'success' : 'accent'} /></div>}
      <AlertDialog isOpen={Boolean(pendingOpenId) || pendingClose} onOpenChange={(open) => { if (!open) { setPendingClose(false); decideOpen(false); } }} title={pendingClose ? '편집기 닫기' : '사진 열기'} description="저장하지 않은 편집 내용이 사라집니다." actionLabel={pendingClose ? '닫기' : '열기'} cancelLabel="취소" onAction={() => { if (pendingClose) { setPendingClose(false); closeEditor(); } else decideOpen(true); }} />
    </Dialog>
    {/* 헤더와 편집기 양쪽에서 여는 프리셋 관리 — 편집기 밖에 두어 단독으로도 열린다 */}
    <PresetsDialog key={presetsSession} cameraPrefill={cameraPrefill} isOpen={presetsOpen} onOpenChange={setPresetsOpen} data={presets} loading={presetsLoading} onDataChange={updatePresets} designs={myDesigns} onDesignsChange={setMyDesigns} onDesignSaved={(saved) => setOverrides((previous) => refreshStripDesign(previous, saved))} photographer={defaultPhotographer} mode={profileMode} />
    {!editorOpen && saveProgress && <div className="album-save-progress" role="status" aria-live="polite"><ProgressBar label={saveProgress.label} value={saveProgress.percent} hasValueLabel={!saveProgress.done && saveProgress.percent !== undefined} isIndeterminate={saveProgress.percent === undefined} variant={saveProgress.done ? 'success' : 'accent'} /></div>}
  </VStack>;
}

// 첫 화면은 서버(page.tsx)가 쿠키로 로그인 여부·첫 페이지·보기 선택을 정해 넘긴다 — 세션 확인 왕복 없이 바로 그린다.
export function HomeClient({ initial, initialView, coverAssets }: { initial: HomeInitial; initialView: AlbumViewMode; coverAssets: CoverAssets }) {
  const [authenticated, setAuthenticated] = useState(initial.mode === 'owner');
  const [authMessage, setAuthMessage] = useState(initial.mode === 'guest' ? initial.authMessage : '');
  // 다른 사람 페이지를 보는 로그인한 허용 계정(로그아웃하면 null)
  const [viewer, setViewer] = useState(initial.mode === 'guest' ? initial.viewer : null);
  const { page } = initial;
  const pagePath = page.isHome || !page.slug ? '/' : `/u/${page.slug}`;
  // 서버가 준 첫 페이지는 처음 그 화면에만 쓴다(로그아웃 뒤 게스트 화면은 지금처럼 API로 받는다)
  const [guestInitial] = useState(initial.mode === 'guest' ? initial.album : null);
  const [ownerInitial] = useState(initial.mode === 'owner' ? initial.album : null);
  const [demo, setDemo] = useState<{ component: ComponentType<{ count: number }>; count: number } | null>(null);
  // 커버는 `/`(홈 프로필)에만 붙는다
  const [covers, setCovers] = useState<CoverEntry[]>(page.isHome ? COVERS : []);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      const count = Number(new URLSearchParams(window.location.search).get('mosaicDemo'));
      if (Number.isInteger(count) && count > 0) {
        void import('@/components/MosaicDemo').then(({ default: component }) => setDemo({ component, count: Math.min(count, 100) }));
      }
      // 커버 화면 틀 확인용 시험 커버(사진 없음)
      if (page.isHome && new URLSearchParams(window.location.search).has('coverDemo')) void import('@/covers/demo').then(({ DEMO_COVERS }) => setCovers(DEMO_COVERS));
    }
  }, [page.isHome]);

  useEffect(() => {
    // 새로고침 때 같은 오류가 다시 뜨지 않도록 서버가 읽은 auth_error를 주소에서 지운다
    const url = new URL(window.location.href);
    if (url.searchParams.has('auth_error')) { url.searchParams.delete('auth_error'); window.history.replaceState(null, '', url); }
    const { data: { subscription } } = createClient().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { abortPendingUploads(); clearLogoCache(); setAuthenticated(false); setViewer(null); }
    });
    return () => { subscription.unsubscribe(); };
  }, []);

  async function signIn() {
    setAuthMessage('');
    // 로그인 뒤 지금 페이지로 돌아온다(콜백이 이 쿠키를 읽어 `/`·`/u/<slug>`만 받고 지운다)
    document.cookie = `${LOGIN_NEXT_COOKIE}=${pagePath}; path=/; max-age=${LOGIN_NEXT_MAX_AGE}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`;
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) setAuthMessage('로그인하지 못했습니다. 다시 시도해 주세요.');
    } catch { setAuthMessage('로그인하지 못했습니다. 다시 시도해 주세요.'); }
  }

  if (demo) { const Demo = demo.component; return <Demo count={demo.count} />; }
  // 커버가 있으면 첫 화면은 커버, 한 번 스크롤하면 바로 아래 격자(게스트·소유자 같은 커버)
  return <>
    {covers.length > 0 && <CoverLanding covers={covers} assets={coverAssets} />}
    <div id="album">
      {authenticated
        ? <Editor initialAlbum={ownerInitial} initialView={initialView} defaultPhotographer={initial.mode === 'owner' ? initial.photographer : ''} profileMode={initial.mode === 'owner' ? initial.profileMode : 'film'} homeHref={pagePath} onSignOut={() => { clearLogoCache(); setAuthenticated(false); setAuthMessage(''); }} />
        // 비로그인·허용되지 않은 계정·다른 허용 계정은 이 페이지 주인의 공개 사진만 보는 게스트 앨범
        : <GuestAlbum slug={page.slug} homeHref={pagePath} onSignIn={signIn} viewer={viewer} onSignOut={() => setViewer(null)} authMessage={authMessage} initial={guestInitial} />}
    </div>
  </>;
}
