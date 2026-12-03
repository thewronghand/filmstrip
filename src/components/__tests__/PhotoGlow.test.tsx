// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Glow } from '@/lib/glow';

const mocks = vi.hoisted(() => ({ fromPlaceholder: vi.fn() }));
vi.mock('@/lib/glow-image', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/glow-image')>(), glowFromPlaceholder: mocks.fromPlaceholder }));
import { PhotoGlow } from '@/components/PhotoGlow';

const glowA: Glow = { v: 1, base: '#aaaaaa', blobs: [{ c: '#d0603a', x: 0.3, y: 0.4, rx: 0.5, ry: 0.42, a: 12 }] };
const glowB: Glow = { v: 1, base: '#bbbbbb', blobs: [{ c: '#3a70d0', x: 0.7, y: 0.6, rx: 0.6, ry: 0.45, a: -30 }] };
const placeholder = 'data:image/jpeg;base64,YWJj';
let container: HTMLDivElement;
let root: Root;
let idle: (() => void)[];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  idle = [];
  vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
  vi.stubGlobal('cancelIdleCallback', (handle: number) => { idle[handle - 1] = () => {}; });
  mocks.fromPlaceholder.mockReset().mockResolvedValue(glowB);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const blobColor = () => container.querySelector<HTMLElement>('.photo-glow-blob')?.style.getPropertyValue('--c') ?? null;

describe('PhotoGlow', () => {
  it('keeps the colours fixed while fading even if a backfilled glow arrives', () => {
    act(() => root.render(<PhotoGlow id="p" glow={null} width={600} height={400} />));
    expect(blobColor()).toBeNull();
    act(() => root.render(<PhotoGlow id="p" glow={glowA} width={600} height={400} />));
    expect(blobColor()).toBe('#d0603a');
    act(() => root.render(<PhotoGlow id="p" glow={glowA} width={600} height={400} fading />));
    act(() => root.render(<PhotoGlow id="p" glow={glowB} width={600} height={400} fading />));
    expect(blobColor()).toBe('#d0603a');
    expect(container.querySelector<HTMLElement>('.photo-glow')!.style.getPropertyValue('--glow-base')).toBe('#aaaaaa');
  });

  it('computes the placeholder fallback only when the browser is idle', async () => {
    act(() => root.render(<PhotoGlow id="p" placeholder={placeholder} width={600} height={400} />));
    expect(mocks.fromPlaceholder).not.toHaveBeenCalled();
    expect(idle).toHaveLength(1);
    await act(async () => { idle[0](); await Promise.resolve(); });
    expect(mocks.fromPlaceholder).toHaveBeenCalledWith('p', placeholder);
    expect(blobColor()).toBe('#3a70d0');
  });

  it('cancels a fallback that has not started when the effect ends or fades first', () => {
    act(() => root.render(<PhotoGlow id="p" placeholder={placeholder} width={600} height={400} />));
    act(() => root.render(<PhotoGlow id="p" placeholder={placeholder} width={600} height={400} fading />));
    for (const run of idle) run();
    expect(mocks.fromPlaceholder).not.toHaveBeenCalled();
    act(() => root.render(<PhotoGlow id="q" placeholder={placeholder} width={600} height={400} />));
    act(() => root.unmount());
    for (const run of idle) run();
    expect(mocks.fromPlaceholder).not.toHaveBeenCalled();
    root = createRoot(container);
  });

  it('pauses the motion when the photo could not be loaded', () => {
    act(() => root.render(<PhotoGlow id="p" glow={glowA} width={600} height={400} failed />));
    expect(container.querySelector('.photo-glow')!.className).toContain('photo-glow-paused');
  });
});
