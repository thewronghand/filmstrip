// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlbumItem } from '@/lib/album-gallery';

// jsdom에는 <dialog> 모달·캔버스가 없어 껍데기와 렌더를 바꿔 둔다
vi.mock('@astryxdesign/core/Dialog', () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ title }: { title: ReactNode }) => <h2>{title}</h2>,
}));
vi.mock('@astryxdesign/core/SegmentedControl', () => ({
  SegmentedControl: ({ label, children, onChange, isDisabled }: { label: string; children: ReactNode; onChange: (value: string) => void; isDisabled?: boolean }) =>
    <div role="radiogroup" aria-label={label} data-disabled={isDisabled ? 'true' : undefined} onClick={(event) => { const value = (event.target as HTMLElement).dataset.value; if (value && !isDisabled) onChange(value); }}>{children}</div>,
  SegmentedControlItem: ({ value, label }: { value: string; label: string }) => <button type="button" data-value={value}>{label}</button>,
}));
const mocks = vi.hoisted(() => ({ fetchAlbumFile: vi.fn(), renderInstaPad: vi.fn() }));
vi.mock('@/lib/album-gallery', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/album-gallery')>()), fetchAlbumFile: mocks.fetchAlbumFile }));
vi.mock('@/lib/insta-pad', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/insta-pad')>()), renderInstaPad: mocks.renderInstaPad }));
import { InstaExportDialog } from '@/components/InstaExportDialog';

const item = (id: string): AlbumItem => ({ id, updated_at: '2026-12-01T00:00:00Z', original_key: `o/${id}`, rendered_key: `r/${id}`, thumbnail_key: `t/${id}`, thumbnail_width: 10, thumbnail_height: 10, original_filename: `${id}.jpg`, placeholder: null, is_public: true });
let container: HTMLDivElement;
let root: Root;
let share: ReturnType<typeof vi.fn>;
let revoke: ReturnType<typeof vi.fn>;
let urlCount = 0;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.fetchAlbumFile.mockReset().mockImplementation(async () => new Blob(['src'], { type: 'image/jpeg' }));
  mocks.renderInstaPad.mockReset().mockImplementation(async () => ({ blob: new Blob(['out'], { type: 'image/jpeg' }), width: 600, height: 600, scaled: false }));
  share = vi.fn(() => new Promise<void>(() => {}));
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  urlCount = 0;
  revoke = vi.fn();
  vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => `blob:preview-${++urlCount}`, revokeObjectURL: revoke }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
  vi.unstubAllGlobals();
});

async function flush() {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
function render() {
  act(() => root.render(<InstaExportDialog items={[item('a'), item('b')]} names={['a-filmstrip.jpg', 'b-filmstrip.jpg']} platform="ios" fileShare onClose={() => {}} />));
}
function button(label: string) {
  const found = [...container.querySelectorAll('button')].find((element) => element.getAttribute('aria-label') === label || element.textContent === label);
  if (!found) throw new Error(`버튼 없음: ${label}`);
  return found;
}
async function prepareShare() {
  render();
  await flush();
  act(() => button('공유').click());
  await flush();
  expect(container.textContent).toContain('2장을 공유할 준비가 됐습니다.');
}

describe('InstaExportDialog interaction', () => {
  it('calls navigator.share synchronously inside the share click', async () => {
    await prepareShare();
    act(() => {
      button('공유').click();
      // 클릭 처리 안에서 await 없이 불렸는지 — 사용자 제스처 유지
      expect(share).toHaveBeenCalledTimes(1);
    });
    const files = (share.mock.calls[0] as [{ files: File[] }])[0].files;
    expect(files.map((file) => file.name)).toEqual(['a-filmstrip_ig_1x1.jpg', 'b-filmstrip_ig_1x1.jpg']);
  });

  it('renders export files at full resolution and the preview downscaled', async () => {
    await prepareShare();
    const options = mocks.renderInstaPad.mock.calls.map((call) => (call as [Blob, unknown, { outputMaxSide?: number }])[2]);
    expect(options[0].outputMaxSide).toBe(1600);
    expect(options.slice(1).every((option) => option.outputMaxSide === undefined)).toBe(true);
  });

  it('drops the prepared bundle when the ratio or color changes', async () => {
    await prepareShare();
    act(() => (container.querySelector('[data-value="4:5"]') as HTMLElement).click());
    expect(container.textContent).not.toContain('공유할 준비가 됐습니다.');
    await flush();
    act(() => button('공유').click());
    await flush();
    act(() => (container.querySelector('[data-value="black"]') as HTMLElement).click());
    expect(container.textContent).not.toContain('공유할 준비가 됐습니다.');
  });

  it('draws the preview under StrictMode double mounting', async () => {
    // 첫 마운트의 원본 요청이 정리(abort)로 끊겨도 재마운트 뒤 다시 받아 그려야 한다
    mocks.fetchAlbumFile.mockImplementation((_item: AlbumItem, _name: string, signal?: AbortSignal) => new Promise<Blob>((resolve, reject) => {
      if (signal?.aborted) { reject(new DOMException('취소', 'AbortError')); return; }
      signal?.addEventListener('abort', () => reject(new DOMException('취소', 'AbortError')));
      setTimeout(() => resolve(new Blob(['src'])), 0);
    }));
    act(() => root.render(<StrictMode><InstaExportDialog items={[item('a')]} names={['a-filmstrip.jpg']} platform="desktop" fileShare={false} onClose={() => {}} /></StrictMode>));
    await flush();
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:preview-/);
    expect(container.textContent).toContain('600 × 600');
  });

  it('retries a failed preview after moving away and back, keeping the error live region mounted', async () => {
    let failA = true;
    mocks.fetchAlbumFile.mockImplementation(async (target: AlbumItem) => new Blob([target.id]));
    mocks.renderInstaPad.mockImplementation(async () => {
      if (failA) { failA = false; throw new Error('미리보기 실패'); }
      return { blob: new Blob(['out']), width: 600, height: 600, scaled: false };
    });
    render();
    // 오류 알림 영역은 오류 전에도 있어야 한다
    const live = container.querySelector('h2 + div[role="status"]');
    expect(live).not.toBeNull();
    await flush();
    expect(container.textContent).toContain('미리보기 실패');
    expect(button('다시 시도')).toBeTruthy();
    expect(container.querySelector('h2 + div[role="status"]')).toBe(live);
    act(() => button('다음').click());
    await flush();
    act(() => button('이전').click());
    await flush();
    // A로 돌아오면 다시 그린다(스켈레톤에 멈추지 않음)
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:preview-/);
    expect(container.textContent).toContain('1 / 2');
    expect(container.textContent).not.toContain('미리보기 실패');
  });

  it('clears the failure banner when returning to an already drawn photo', async () => {
    mocks.fetchAlbumFile.mockImplementation(async (target: AlbumItem) => new Blob([target.id]));
    let calls = 0;
    // A는 성공, B는 실패
    mocks.renderInstaPad.mockImplementation(async () => {
      calls++;
      if (calls === 2) throw new Error('미리보기 실패');
      return { blob: new Blob(['out']), width: 600, height: 600, scaled: false };
    });
    render();
    await flush();
    expect(container.querySelector('img')).not.toBeNull();
    act(() => button('다음').click());
    await flush();
    expect(container.textContent).toContain('미리보기 실패');
    act(() => button('이전').click());
    await flush();
    expect(container.textContent).toContain('1 / 2');
    expect(container.querySelector('img')).not.toBeNull();
    expect(container.textContent).not.toContain('미리보기 실패');
  });

  it('aborts a stale in-flight preview and draws the latest photo', async () => {
    const signals = new Map<string, AbortSignal>();
    mocks.fetchAlbumFile.mockImplementation((target: AlbumItem, _name: string, signal?: AbortSignal) => {
      if (signal) signals.set(target.id, signal);
      if (target.id === 'b') return Promise.resolve(new Blob(['b']));
      // A는 끊기기 전까지 끝나지 않는다
      return new Promise<Blob>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('취소', 'AbortError'))));
    });
    render();
    await flush();
    expect(signals.get('a')?.aborted).toBe(false);
    act(() => button('다음').click());
    await flush();
    expect(signals.get('a')?.aborted).toBe(true);
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:preview-/);
    expect(container.textContent).toContain('2 / 2');
  });

  it('draws the preview under StrictMode even when the aborted render still completes', async () => {
    // 기본 mock은 signal을 무시하고 끝까지 렌더한다 — 성공 경로에서 abort를 본 뒤에도 이어 그려야 한다
    act(() => root.render(<StrictMode><InstaExportDialog items={[item('a')]} names={['a-filmstrip.jpg']} platform="desktop" fileShare={false} onClose={() => {}} /></StrictMode>));
    await flush();
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:preview-/);
  });

  it('revokes the preview URL on unmount', async () => {
    render();
    await flush();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:preview-1');
    act(() => root.unmount());
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
    root = createRoot(container);
  });

  it('aborts in-flight work on unmount', async () => {
    let seen: AbortSignal | undefined;
    mocks.fetchAlbumFile.mockImplementation((_item: AlbumItem, _name: string, signal?: AbortSignal) => { seen = signal; return new Promise(() => {}); });
    render();
    await flush();
    expect(seen?.aborted).toBe(false);
    act(() => root.unmount());
    expect(seen?.aborted).toBe(true);
    root = createRoot(container);
  });

  it('labels the first real share bundle as the first even when an earlier bundle failed entirely', async () => {
    const items = Array.from({ length: 11 }, (_, index) => item(`p${index}`));
    // 앞 10장(첫 묶음)은 전부 실패, 11번째만 성공
    const sources = new Map<Blob, string>();
    mocks.renderInstaPad.mockImplementation(async (source: Blob, _settings: unknown, options: { outputMaxSide?: number }) => {
      if (!options.outputMaxSide && sources.get(source) !== 'p10') throw new Error('boom');
      return { blob: new Blob(['out']), width: 600, height: 600, scaled: false };
    });
    mocks.fetchAlbumFile.mockImplementation(async (target: AlbumItem) => { const blob = new Blob([target.id]); sources.set(blob, target.id); return blob; });
    act(() => root.render(<InstaExportDialog items={items} names={items.map((entry) => `${entry.id}.jpg`)} platform="ios" fileShare onClose={() => {}} />));
    await flush();
    act(() => button('공유').click());
    await flush();
    expect(container.textContent).toContain('사진을 공유할 준비가 됐습니다.');
    expect(container.textContent).toContain('10장은 만들지 못해 뺐습니다.');
    expect(button('공유')).toBeTruthy();
  });

  it('locks paging while exporting', async () => {
    mocks.renderInstaPad.mockImplementation(async (_source: Blob, _settings: unknown, options: { outputMaxSide?: number }) => {
      if (!options.outputMaxSide) return new Promise(() => {});
      return { blob: new Blob(['out']), width: 600, height: 600, scaled: false };
    });
    render();
    await flush();
    expect(button('다음').getAttribute('aria-disabled')).not.toBe('true');
    act(() => button('공유').click());
    await flush();
    expect(button('다음').getAttribute('aria-disabled')).toBe('true');
  });
});
