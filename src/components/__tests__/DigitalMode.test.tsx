// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PresetData } from '@/lib/models';

// jsdom에는 <dialog> 모달이 없어 껍데기만 둔다. 격자·저장소·로그인은 이 시험과 무관해 바꿔 둔다
vi.mock('@astryxdesign/core/Dialog', () => ({
  Dialog: ({ children, isOpen }: { children: ReactNode; isOpen: boolean }) => isOpen ? <div>{children}</div> : null,
  DialogHeader: ({ title }: { title: ReactNode }) => <h2>{title}</h2>,
}));
vi.mock('@astryxdesign/core/AlertDialog', () => ({ AlertDialog: () => null }));
vi.mock('@astryxdesign/core/Drawer', () => ({ Drawer: () => null, DrawerHeader: () => null }));
vi.mock('@/components/AlbumGrid', () => ({
  AlbumGrid: ({ onCreate }: { onCreate: () => void }) => <button type="button" onClick={onCreate}>새로 만들기</button>,
  albumSaveChange: () => null,
}));
const presets: PresetData & { failedLogoIds: string[] } = {
  cameras: [{ id: 'cam', brand: 'FUJIFILM', model: 'X100V', lens: '' }],
  films: [{ id: 'film', brand: 'Kodak', name: 'Portra', iso: 400 }],
  logos: [],
  failedLogoIds: [],
};
vi.mock('@/lib/presets-repo', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/presets-repo')>()), readPresets: async () => presets }));
vi.mock('@/lib/strip-designs-repo', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/strip-designs-repo')>()), readStripDesigns: async () => [] }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }) }));

import { HomeClient } from '@/app/HomeClient';
import { Providers } from '@/app/providers';
import type { ProfileMode } from '@/lib/profile';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
function button(label: string, scope: ParentNode = container) {
  const found = [...scope.querySelectorAll('button')].find((element) => element.getAttribute('aria-label') === label || element.textContent === label);
  if (!found) throw new Error(`버튼 없음: ${label}`);
  return found;
}
function labels(scope: ParentNode = container): string[] { return [...scope.querySelectorAll('label')].map((element) => element.textContent?.trim() ?? ''); }
async function renderOwner(profileMode: ProfileMode) {
  act(() => root.render(<Providers><HomeClient initial={{ mode: 'owner', page: { slug: 'friend_a', isHome: false }, photographer: 'friend', profileMode, album: { items: [], urls: {} } }} initialView="grid" coverAssets={{}} /></Providers>));
  await flush();
}
async function openEditor() {
  act(() => button('새로 만들기').click());
  await flush();
}
function editorPanel(): HTMLElement {
  const panel = container.querySelector<HTMLElement>('[aria-label="촬영 정보"]');
  if (!panel) throw new Error('편집기 입력 영역이 없습니다.');
  return panel;
}
function tabLabel(): string { return container.querySelector('#preset-tab-presets-trigger')?.textContent?.trim() ?? ''; }
// 띠 구성 선택 상자(입력 영역의 첫 선택 상자) 버튼에 보이는 지금 값
function designText(): string { return editorPanel().querySelector('button[role="combobox"]')?.firstElementChild?.textContent?.trim() ?? ''; }

describe('digital mode editor and presets', () => {
  it('film mode keeps the film selector, the classic composition, and the camera·film tab', async () => {
    await renderOwner('film');
    await openEditor();
    expect(labels(editorPanel())).toContain('필름');
    expect(designText()).toBe('기본');
    act(() => button('프리셋', editorPanel()).click());
    await flush();
    expect(tabLabel()).toContain('카메라·필름');
    expect(container.querySelector('#film-title')).not.toBeNull();
    // 띠 디자인 확인 화면도 그대로 필름 프리셋으로 시험한다
    expect(labels()).not.toContain('필름 시뮬레이션');
    expect(container.textContent).toContain('Portra');
  });

  it('digital mode hides the film selector and film list, keeps film data, and starts with the digital composition', async () => {
    await renderOwner('digital');
    await openEditor();
    expect(labels(editorPanel())).not.toContain('필름');
    expect(labels(editorPanel())).toContain('카메라');
    expect(designText()).toBe('디지털');
    act(() => button('프리셋', editorPanel()).click());
    await flush();
    expect(container.querySelector('#film-title')).toBeNull();
    expect(container.textContent).not.toContain('Portra');
    expect(tabLabel()).toContain('카메라');
    expect(tabLabel()).not.toContain('필름');
    expect(labels()).toContain('필름 시뮬레이션');
    expect(container.textContent).toContain('X100V');
  });
});
