export interface SaveTargets { album: boolean; file: boolean }
export const DEFAULT_SAVE_TARGETS: SaveTargets = { album: true, file: true };
const STORAGE_KEY = 'filmstrip.saveTargets';

export function readSaveTargets(): SaveTargets {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (value && typeof value === 'object' && 'album' in value && 'file' in value && typeof value.album === 'boolean' && typeof value.file === 'boolean') {
      return { album: value.album, file: value.file };
    }
  } catch { /* 저장소를 쓸 수 없거나 값이 잘못되면 기본값을 사용한다. */ }
  return { ...DEFAULT_SAVE_TARGETS };
}

export function writeSaveTargets(targets: SaveTargets): void {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(targets)); }
  catch { /* 저장소를 쓸 수 없어도 이번 선택은 유지한다. */ }
}

export function canCompleteSave(targets: SaveTargets, preparing: boolean, ready: boolean): boolean {
  return (targets.album || targets.file) && !preparing && ready;
}

export type ExportResult = 'shared' | 'downloaded' | 'cancelled' | 'skipped';


// 게스트 공개 체크의 지난 선택(새 사진에만 쓴다). 저장 대상과 같은 localStorage에 둔다.
const PUBLIC_STORAGE_KEY = 'filmstrip.savePublic';

export function readPublicChoice(): boolean {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PUBLIC_STORAGE_KEY) ?? 'null');
    if (typeof value === 'boolean') return value;
  } catch { /* 저장소를 쓸 수 없거나 값이 잘못되면 기본값(공개)을 사용한다. */ }
  return true;
}

export function writePublicChoice(value: boolean): void {
  try { window.localStorage.setItem(PUBLIC_STORAGE_KEY, JSON.stringify(value)); }
  catch { /* 저장소를 쓸 수 없어도 이번 선택은 유지한다. */ }
}

/** 앨범에서 연 기존 사진은 그 사진의 현재 공개 여부, 새 사진은 기억된 값으로 시작한다. */
export function initialPublicChoice(albumPublic: boolean | undefined, remembered: () => boolean): boolean {
  return albumPublic ?? remembered();
}
