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

