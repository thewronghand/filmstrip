'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { glowAspect, glowBlobStyles, type Glow } from '@/lib/glow';
import { glowFromPlaceholder, whenIdle } from '@/lib/glow-image';

/** 걷힘 시간(globals.css .photo-glow-fx의 opacity 700ms)보다 조금 길게 — transitionend가 오지 않아도 효과 층을 뺀다 */
const FADE_FALLBACK_MS = 900;

interface Props {
  /** 움직임 난수 시드(사진 id) */
  id: string;
  glow?: Glow | null;
  /** glow가 없을 때 대체값을 뽑을 흐린 미리보기 */
  placeholder?: string | null;
  /** 사진(썸네일) 크기 — 번짐 높이 환산용 */
  width: number;
  height: number;
  /** 사진이 준비돼 효과 층을 걷는 중 */
  fading?: boolean;
  /** 걷힘이 끝남(부모가 효과 층을 DOM에서 뺀다) */
  onFaded?: () => void;
  /** 사진을 끝내 받지 못함 — 효과는 남기되 움직임을 멈춘다 */
  failed?: boolean;
}

/**
 * 사진 칸 로딩 효과 — 바탕색 + 색 번짐(3~5개, 천천히 움직임) + 그레인. 시안 v4 그대로.
 * 서버 HTML과 첫 클라이언트 렌더는 glow(서버 데이터)만으로 같은 결과를 낸다(id 고정 난수). 대체값 계산은 마운트 후 한가할 때.
 */
export function PhotoGlow({ id, glow, placeholder, width, height, fading = false, onFaded, failed = false }: Props) {
  const [fallback, setFallback] = useState<{ source: string; glow: Glow | null } | null>(null);
  useEffect(() => {
    // 걷히기 시작했으면 대체값은 더 필요 없다(시작 전이면 취소)
    if (glow || !placeholder || fading) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      void glowFromPlaceholder(id, placeholder).then((value) => { if (!cancelled) setFallback({ source: placeholder, glow: value }); });
    });
    return () => { cancelled = true; cancelIdle(); };
  }, [id, glow, placeholder, fading]);
  const current = glow ?? (fallback && fallback.source === placeholder ? fallback.glow : null);
  // 걷히는 동안에는 색을 고정한다 — 그 사이 백필로 glow가 들어와도 효과 층 색이 갑자기 바뀌지 않게
  const [steady, setSteady] = useState(current);
  if (!fading && steady !== current) setSteady(current);
  const used = fading ? steady : current;
  const blobs = useMemo(() => used ? glowBlobStyles(id, used, glowAspect(width, height)) : [], [id, used, width, height]);

  useEffect(() => {
    if (!fading || !onFaded) return;
    const timer = window.setTimeout(onFaded, FADE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [fading, onFaded]);

  return <div className={`photo-glow${fading ? ' photo-glow-fading' : ''}${failed ? ' photo-glow-paused' : ''}`} aria-hidden="true" style={used ? { '--glow-base': used.base } as CSSProperties : undefined}>
    <div className="photo-glow-fx" onTransitionEnd={(event) => { if (fading && event.target === event.currentTarget && event.propertyName === 'opacity') onFaded?.(); }}>
      {blobs.map((style, index) => <div key={index} className="photo-glow-blob" style={style as CSSProperties} />)}
      <div className="photo-glow-grain" />
    </div>
  </div>;
}

/** 사진 비율과 다른 영역(상세보기)에서 사진이 들어갈 자리에만 효과를 그린다 */
export function FittedPhotoGlow(props: Props) {
  return <div className="photo-glow-fit" style={{ '--glow-r': String(props.width / props.height) } as CSSProperties}><PhotoGlow {...props} /></div>;
}
