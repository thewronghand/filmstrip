'use client';

import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { CoverWordmark } from '@/components/CoverWordmark';
import type { CoverAssets } from '@/covers/assets';
import type { CoverEntry } from '@/covers/types';
import { classifySwipe, dragCommit, easeOutQuart, isModalOpen, settleTarget, stepCover } from '@/lib/cover-nav';

/** 자동 전환 간격 — 커버마다 등장 연출(최대 약 5.5초)이 끝나고 충분히 머문 뒤 넘어간다(사용자 결정 15초, 2026-12-08) */
const AUTO_MS = 15000;
/** 커버 → 격자 이동 시간 */
const SCROLL_MS = 700;
/** 이동이 끝난 뒤 트랙패드 관성 휠을 무시하는 시간 */
const SETTLE_LOCK_MS = 350;

function Emblem() {
  // public/filmstrip-logo.svg와 같은 세 막대(흰 바탕 없이 글자색으로)
  return <svg className="cover-emblem" viewBox="0 0 152 152" aria-hidden="true">
    <path d="M0 0H152V34C152 39.5228 147.523 44 142 44H0V0Z" fill="currentColor" />
    <path d="M0 54H101V88C101 93.5228 96.5229 98 91 98H0V54Z" fill="currentColor" />
    <path d="M0 108H50V142C50 147.523 45.5228 152 40 152H0V108Z" fill="currentColor" />
  </svg>;
}

function modalOpen() {
  return isModalOpen(document);
}

/**
 * 홈 첫 화면의 커버(작품) 캐러셀. 넓은 화면은 왼쪽 커버 + 오른쪽 바탕색·큰 로고, 세로 화면은 커버만(쓸어서 조작).
 * 커버에서 아래로 한 번(휠·스와이프·키) 움직이면 바로 아래 격자 맨 위로 부드럽게 이동하고, 격자 맨 위에서 위로 움직이면 돌아온다.
 */
export function CoverLanding({ covers, assets }: { covers: CoverEntry[]; assets: CoverAssets }) {
  const root = useRef<HTMLElement>(null);
  // 지금 커버, 방금 떠난 커버(없으면 -1), 넘긴 방향(1 = 다음, -1 = 이전) — 가로 슬라이드 방향을 정한다
  const [nav, setNav] = useState({ index: 0, leaving: -1, dir: 1 });
  const index = nav.index;
  // 멈춤 이유를 따로 둔다 — 마우스가 나가도 키보드 포커스가 안에 있으면 계속 멈춤
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const paused = hovered || focused || touching;
  const [visible, setVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [timerKey, setTimerKey] = useState(0);
  const animating = useRef(false);
  const frameId = useRef(0);
  const lockUntil = useRef(0);
  const count = covers.length;
  const current = covers[Math.min(index, count - 1)];

  const go = useCallback((step: number) => {
    setNav((value) => {
      const next = stepCover(value.index, count, step);
      return next === value.index ? value : { index: next, leaving: value.index, dir: step < 0 ? -1 : 1 };
    });
    setTimerKey((value) => value + 1);
  }, [count]);

  const gridTop = useCallback(() => {
    const element = root.current;
    return element ? element.offsetTop + element.offsetHeight : 0;
  }, []);

  const scrollToY = useCallback((wanted: number) => {
    // 격자가 짧아 끝까지 못 가는 경우엔 갈 수 있는 끝까지만
    const target = Math.max(0, Math.min(wanted, document.documentElement.scrollHeight - window.innerHeight));
    cancelAnimationFrame(frameId.current);
    const start = window.scrollY;
    const distance = target - start;
    if (Math.abs(distance) < 1) { animating.current = false; return; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { window.scrollTo(0, target); return; }
    animating.current = true;
    const began = performance.now();
    const frame = (now: number) => {
      const t = (now - began) / SCROLL_MS;
      window.scrollTo(0, start + distance * easeOutQuart(t));
      if (t < 1) frameId.current = requestAnimationFrame(frame);
      else { animating.current = false; lockUntil.current = performance.now() + SETTLE_LOCK_MS; }
    };
    frameId.current = requestAnimationFrame(frame);
  }, []);

  // 커버 구역이 화면에 보일 때만 자동 전환
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio > 0.5), { threshold: [0, 0.5, 1] });
    observer.observe(element);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setReducedMotion(motion.matches);
    syncMotion();
    motion.addEventListener('change', syncMotion);
    return () => { observer.disconnect(); motion.removeEventListener('change', syncMotion); };
  }, []);

  useEffect(() => {
    if (count < 2 || paused || !visible || reducedMotion) return;
    const timer = window.setTimeout(() => { if (document.visibilityState === 'visible') go(1); else setTimerKey((value) => value + 1); }, AUTO_MS);
    return () => window.clearTimeout(timer);
  }, [count, paused, visible, reducedMotion, timerKey, go]);

  // 주소가 #album이면 격자에서 시작
  useEffect(() => {
    if (window.location.hash === '#album') window.scrollTo(0, gridTop());
  }, [gridTop]);

  // 휠: 커버 구역(격자 맨 위 포함)에서는 한 번 움직임 = 한 화면 이동
  useEffect(() => {
    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      if (modalOpen()) return;
      const top = gridTop();
      const y = window.scrollY;
      const inCover = y < top - 1;
      const atGridTop = Math.abs(y - top) <= 1;
      const now = performance.now();
      // 이동 중·직후의 관성 휠은 끝날 때까지 삼킨다(이어지는 동안 잠금 연장) — 격자에 닿자마자 더 내려가지 않게
      if (animating.current || now < lockUntil.current) {
        if (inCover || atGridTop) { event.preventDefault(); lockUntil.current = Math.max(lockUntil.current, now + 200); }
        return;
      }
      if (!inCover && !(atGridTop && event.deltaY < 0)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 2) return;
      scrollToY(event.deltaY > 0 ? top : 0);
    }
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [gridTop, scrollToY]);

  // 터치: 커버 위 세로 스와이프는 격자로, 가로 스와이프는 커버 넘김
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let start: { x: number; y: number } | null = null;
    function onStart(event: TouchEvent) {
      if (event.touches.length !== 1) { start = null; return; }
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      setTouching(true);
    }
    function onMove(event: TouchEvent) {
      if (!start || event.touches.length !== 1) return;
      // 커버 위에서는 페이지가 손가락을 따라 끌려가지 않게 한다
      if (event.cancelable) event.preventDefault();
      // 세로로 조금만 끌어도 손을 떼기 전에 바로 넘긴다(가로 넘김은 손을 뗄 때 판정)
      const touch = event.touches[0];
      const commit = dragCommit(touch.clientX - start.x, touch.clientY - start.y);
      if (!commit) return;
      start = null;
      scrollToY(commit === 'up' ? gridTop() : 0);
    }
    function onEnd(event: TouchEvent) {
      setTouching(false);
      if (!start) return;
      const touch = event.changedTouches[0];
      const swipe = classifySwipe(touch.clientX - start.x, touch.clientY - start.y);
      start = null;
      if (swipe === 'up') scrollToY(gridTop());
      else if (swipe === 'down') scrollToY(0);
      else if (swipe === 'left') go(1);
      else if (swipe === 'right') go(-1);
    }
    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: false });
    element.addEventListener('touchend', onEnd);
    element.addEventListener('touchcancel', onEnd);
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onEnd);
    };
  }, [gridTop, scrollToY, go]);

  // 격자 맨 위에서 손가락으로 끌어 올리다 중간에 멈추면(또는 스크롤바로 끌다 놓으면) 가던 방향 끝으로 붙인다
  useEffect(() => {
    let lastY = window.scrollY;
    let direction: 'down' | 'up' = 'down';
    let timer = 0;
    function onScroll() {
      const y = window.scrollY;
      if (y !== lastY) direction = y > lastY ? 'down' : 'up';
      lastY = y;
      window.clearTimeout(timer);
      if (animating.current) return;
      timer = window.setTimeout(() => {
        if (animating.current || modalOpen()) return;
        const target = settleTarget(window.scrollY, gridTop(), direction);
        if (target !== null) scrollToY(target);
      }, 140);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); window.clearTimeout(timer); };
  }, [gridTop, scrollToY]);

  // 키보드: 커버 구역에서 ↓·PageDown·Space는 격자로, ←·→는 커버 넘김
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || modalOpen()) return;
      const element = event.target instanceof Element ? event.target : null;
      if (element?.closest('input, textarea, select, [contenteditable="true"]')) return;
      // 버튼·링크 위 Space는 그 버튼을 누르는 것
      if (event.key === ' ' && element?.closest('button, a, [role="button"], summary')) return;
      const top = gridTop();
      const y = window.scrollY;
      if (y < top - 1) {
        if (event.key === 'ArrowDown' || event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey)) { event.preventDefault(); scrollToY(top); }
        else if (event.key === 'ArrowRight' && count > 1) { event.preventDefault(); go(1); }
        else if (event.key === 'ArrowLeft' && count > 1) { event.preventDefault(); go(-1); }
      } else if (Math.abs(y - top) <= 1 && (event.key === 'ArrowUp' || event.key === 'PageUp')) {
        event.preventDefault(); scrollToY(0);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gridTop, scrollToY, go, count]);

  if (!current) return null;
  const style = { '--cover-bg': current.bg, '--cover-ink': current.ink, '--cover-aspect': current.aspect, '--cover-dir': nav.dir } as CSSProperties;
  return <section ref={root} className="cover-landing" data-moved={nav.leaving >= 0 || undefined} style={style} aria-roledescription="carousel" aria-label="커버" onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <div className="cover-stage" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      {covers.map((cover, position) => {
        const active = position === index;
        const Art = cover.Art;
        return <div key={cover.id} className="cover-slide" data-active={active || undefined} data-leaving={position === nav.leaving || undefined} role="group" aria-roledescription="slide" aria-label={`${position + 1} / ${count} ${cover.label}`} aria-hidden={!active} inert={!active}>
          <div className="cover-art"><Art active={active} priority={position === 0} assets={assets} /></div>
        </div>;
      })}
    </div>
    <div className="cover-side">
      {/* 오른쪽 면: 공통 큰 로고 한 장 + 자기 오른쪽 면이 있는 커버마다 한 장씩, 커버와 함께 엇갈려 바뀐다 */}
      <div className="cover-side-layer" data-active={!current.Side || undefined} aria-hidden={Boolean(current.Side)}><div className="cover-logo"><Emblem /><CoverWordmark /></div></div>
      {covers.map((cover, position) => {
        const Side = cover.Side;
        return Side && <div key={cover.id} className="cover-side-layer" data-active={position === index || undefined} aria-hidden={position !== index}><Side active={position === index} /></div>;
      })}
      {count > 1 && <div className="cover-controls">
        <div className="cover-pager">
          <button type="button" className="cover-button" aria-label="이전 커버" onClick={() => go(-1)}><ChevronLeftIcon aria-hidden="true" /></button>
          <span className="cover-count" aria-live={paused ? 'polite' : 'off'}>{String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</span>
          <button type="button" className="cover-button" aria-label="다음 커버" onClick={() => go(1)}><ChevronRightIcon aria-hidden="true" /></button>
        </div>
      </div>}
    </div>
  </section>;
}
