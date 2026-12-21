'use client';

import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadFrameFonts } from '@/lib/font';
import { drawFrame, measureFrameLayout } from '@/lib/frame';
import { stripHeightFor, type FrameLayout } from '@/lib/layout';
import { loadLogo } from '@/lib/logo';
import type { Camera, Film, StoredLogo } from '@/lib/models';
import type { ProfileMode } from '@/lib/profile';
import { deriveSlots, LOGO_KEYS, type StripParts } from '@/lib/slots';
import type { StripDesign } from '@/lib/strip-design';
import { hiddenElementLabel, hiddenElementLabels, hideThresholds, previewPhotoSize, type HideThreshold } from '@/lib/strip-design-edit';

/** 빠른 비율 버튼(가로÷세로) */
export const QUICK_RATIOS: readonly { label: string; ratio: number }[] = [
  { label: '세로 2:3', ratio: 0.67 }, { label: '정사각', ratio: 1 }, { label: '가로 3:2', ratio: 1.5 },
  { label: '와이드 16:9', ratio: 1.78 }, { label: 'XPan', ratio: 2.71 },
];
const MIN_RATIO = 0.5;
const MAX_RATIO = 3;
/** 그리는 canvas 폭(px) — 띠가 패널 폭에서 또렷하게 보일 정도 */
const DRAW_WIDTH = 1400;
/** 띠 위로 보여 줄 사진 높이(띠 높이 대비) — 사진은 위쪽을 잘라 얇은 회색 띠만 남긴다 */
const PHOTO_SLICE = 0.35;

export function isQuickRatio(ratio: number, value: number): boolean { return Math.abs(ratio - value) < 0.005; }

/** 숨김 줄 문구 — 없으면 빈 목록, 다 빼도 넘치면 '넘침'을 덧붙인다. 같은 이름은 한 번만. */
export function hiddenSummary(layout: Pick<FrameLayout, 'hidden' | 'overflow'>, design: StripDesign, parts?: StripParts): string[] {
  const labels = hiddenElementLabels(layout.hidden, design, parts);
  return [...(labels.length ? [`숨김: ${labels.join(', ')}`] : []), ...(layout.overflow ? ['넘침'] : [])];
}
/** 빠지는 비율 문구 — 같은 이름은 먼저(넓은 비율에서) 빠지는 것 하나만. */
export function thresholdSummary(thresholds: readonly HideThreshold[], design: StripDesign, parts?: StripParts): string {
  const seen = new Set<string>();
  return thresholds.flatMap(({ element, ratio }) => {
    const label = hiddenElementLabel(element, design, parts);
    if (seen.has(label)) return [];
    seen.add(label);
    return [`${label} ≤ ${ratio.toFixed(2)}`];
  }).join(' · ');
}
/** 목록에서 사라진 테스트 프리셋은 첫 항목(없으면 '선택 안 함')으로 */
export function availableChoice(id: string, items: readonly { id: string }[]): string {
  return id === 'none' || items.some((item) => item.id === id) ? id : items[0]?.id ?? 'none';
}

// photographer: 촬영자 이름 처음 값(프로필 기본값). mode가 digital이면 필름 프리셋 대신 필름 시뮬레이션 글자로 시험한다
interface Props { design: StripDesign; cameras: Camera[]; films: Film[]; logos: StoredLogo[]; photographer?: string; mode?: ProfileMode }

/** 확인 화면 — 실제 렌더러(drawFrame)로 회색 판 위에 띠를 그리고, 띠 부분만 크게 잘라 보여 준다. */
export function StripDesignPreview({ design, cameras, films, logos, photographer: defaultPhotographer = '', mode = 'film' }: Props) {
  const digital = mode === 'digital';
  const [chosenCamera, setCameraId] = useState(cameras[0]?.id ?? 'none');
  const [chosenFilm, setFilmId] = useState(films[0]?.id ?? 'none');
  const [photographer, setPhotographer] = useState(defaultPhotographer);
  const [date, setDate] = useState('2026-11-16');
  const [iso, setIso] = useState('400');
  const [aperture, setAperture] = useState('5.6');
  const [shutter, setShutter] = useState('1/250');
  const [filmSimulation, setFilmSimulation] = useState('Classic Negative');
  const [ratio, setRatio] = useState(1.5);
  const [layout, setLayout] = useState<FrameLayout | null>(null);
  const [thresholds, setThresholds] = useState<HideThreshold[]>([]);
  const [images, setImages] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map());
  const canvas = useRef<HTMLCanvasElement>(null);
  const cameraId = availableChoice(chosenCamera, cameras);
  const filmId = availableChoice(chosenFilm, films);
  const camera = cameras.find((item) => item.id === cameraId);
  // 디지털 모드는 필름 프리셋을 쓰지 않는다 — 필름 자리는 EXIF 필름 시뮬레이션과 같은 경로로 채운다
  const film = digital ? undefined : films.find((item) => item.id === filmId);
  const slots = useMemo(() => deriveSlots({ date, iso, aperture, shutter, photographer, camera, film }, digital ? { design, exif: { film: filmSimulation } } : { design }), [date, iso, aperture, shutter, photographer, camera, film, design, digital, filmSimulation]);
  const logoIds = LOGO_KEYS.flatMap((key) => { const slot = slots[key]; return slot?.kind === 'image' ? [slot.logoId] : []; }).join('\n');

  useEffect(() => {
    let cancelled = false;
    const ids = logoIds ? logoIds.split('\n') : [];
    for (const logo of logos.filter((item) => ids.includes(item.id))) {
      loadLogo(logo.blob).then((image) => { if (!cancelled) setImages((previous) => new Map(previous).set(logo.id, image)); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [logoIds, logos]);
  // 요소가 빠지기 시작하는 비율 — 같은 맞춤 함수로 비율을 훑는다. 입력 중 매 글자마다 돌지 않게 잠깐 늦춘다
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      loadFrameFonts(slots).then(() => {
        if (cancelled) return;
        const context = document.createElement('canvas').getContext('2d');
        if (!context) return;
        setThresholds(hideThresholds((value) => { const size = previewPhotoSize(value); return measureFrameLayout(context, size.width, size.height, slots, images); }, MIN_RATIO, MAX_RATIO));
      }).catch(() => { if (!cancelled) setThresholds([]); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [slots, images]);
  useEffect(() => {
    let cancelled = false;
    loadFrameFonts(slots).then(() => {
      const target = canvas.current;
      const context = target?.getContext('2d');
      if (cancelled || !target || !context) return;
      // 배치는 실제 사진 크기로 계산하고 scale로 줄여 그린다
      const size = previewPhotoSize(ratio);
      const scale = DRAW_WIDTH / size.width;
      const stripHeight = stripHeightFor(size.width, size.height);
      target.width = DRAW_WIDTH;
      target.height = Math.max(1, Math.round((size.height + stripHeight) * scale));
      setLayout(drawFrame(context, { kind: 'blank', width: size.width, height: size.height, color: '#9a9a96' }, slots, images, scale));
    }).catch(() => { if (!cancelled) setLayout(null); });
    return () => { cancelled = true; };
  }, [slots, ratio, images]);

  const summary = layout ? hiddenSummary(layout, design, slots.parts) : [];
  const marks = thresholds.map((item) => ({ value: item.ratio }));
  // 띠 + 얇은 사진 띠만 보이는 창. canvas는 아래에 붙여 위쪽 사진을 잘라 낸다
  const windowRatio = layout ? `${layout.width} / ${layout.stripHeight * (1 + PHOTO_SLICE)}` : '10 / 1';
  return <VStack className="design-preview" gap={3}>
    <div className="design-preview-window" style={{ aspectRatio: windowRatio }}>
      <canvas ref={canvas} className="design-preview-canvas" role="img" aria-label="띠 디자인 미리보기" />
    </div>
    {/* 슬라이더를 움직이는 동안 계속 읽히지 않게 live 영역으로 두지 않는다 — 비율 값은 슬라이더가 알린다 */}
    <VStack>{summary.map((line) => <Text key={line} as="p" type="supporting">{line}</Text>)}</VStack>
    <Slider label="사진 비율 (가로÷세로)" min={MIN_RATIO} max={MAX_RATIO} step={0.01} value={ratio} onChange={(value: number) => setRatio(value)} formatValue={(value: number) => value.toFixed(2)} valueDisplay="text" marks={marks} />
    <HStack wrap="wrap" gap={1}>{QUICK_RATIOS.map((item) => <ToggleButton key={item.label} label={item.label} size="sm" isPressed={isQuickRatio(item.ratio, ratio)} onPressedChange={() => setRatio(item.ratio)} />)}</HStack>
    {thresholds.length > 0 && <Text as="p" type="supporting">{`빠지는 비율: ${thresholdSummary(thresholds, design, slots.parts)}`}</Text>}
    <details className="design-test-details">
      <summary>테스트 값</summary>
      <Grid className="design-test-values">
        <Selector size="lg" label="카메라" value={cameraId} onChange={setCameraId} options={[{ value: 'none', label: '선택 안 함' }, ...cameras.map((item) => ({ value: item.id, label: `${item.brand} ${item.model}` }))]} />
        {digital
          ? <TextInput size="lg" label="필름 시뮬레이션" value={filmSimulation} onChange={setFilmSimulation} />
          : <Selector size="lg" label="필름" value={filmId} onChange={setFilmId} options={[{ value: 'none', label: '선택 안 함' }, ...films.map((item) => ({ value: item.id, label: `${item.brand} ${item.name}` }))]} />}
        <TextInput size="lg" label="촬영자" value={photographer} onChange={setPhotographer} />
        <TextInput size="lg" label="날짜" value={date} onChange={setDate} />
        <TextInput size="lg" label="ISO" value={iso} onChange={setIso} />
        <TextInput size="lg" label="조리개" value={aperture} onChange={setAperture} />
        <TextInput size="lg" label="셔터" value={shutter} onChange={setShutter} />
      </Grid>
    </details>
  </VStack>;
}
