import { afterEach, describe, expect, it, vi } from 'vitest';

import { canCompleteSave, initialPublicChoice, readPublicChoice, readSaveTargets, writePublicChoice, writeSaveTargets } from '@/lib/save-targets';

const defaults = { album: true, file: true };

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function storage(value: string | null) {
  const getItem = vi.fn(() => value);
  const setItem = vi.fn();
  vi.stubGlobal('window', { localStorage: { getItem, setItem } });
  return { getItem, setItem };
}
describe('save target preferences', () => {
  it('uses both targets by default and reads and writes remembered choices', () => {
    const store = storage(null);
    expect(readSaveTargets()).toEqual(defaults);
    writeSaveTargets({ album: false, file: true });
    expect(store.setItem).toHaveBeenCalledWith('filmstrip.saveTargets', '{"album":false,"file":true}');
    storage('{"album":false,"file":true}');
    expect(readSaveTargets()).toEqual({ album: false, file: true });
  });
  it.each(['{', '{}', '{"album":false,"file":"true"}', 'null'])('uses defaults for invalid stored value %s', (value) => {
    storage(value);
    expect(readSaveTargets()).toEqual(defaults);
  });
  it('keeps the default or current selection when storage access fails', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked'); } });
    expect(readSaveTargets()).toEqual(defaults);
    expect(() => writeSaveTargets({ album: false, file: false })).not.toThrow();
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } });
    expect(readSaveTargets()).toEqual(defaults);
    expect(() => writeSaveTargets(defaults)).not.toThrow();
  });
  it('enables completion only for a prepared image and at least one target', () => {
    expect(canCompleteSave(defaults, true, true)).toBe(false);
    expect(canCompleteSave(defaults, false, false)).toBe(false);
    expect(canCompleteSave({ album: false, file: false }, false, true)).toBe(false);
    expect(canCompleteSave({ album: true, file: false }, false, true)).toBe(true);
    expect(canCompleteSave({ album: false, file: true }, false, true)).toBe(true);
    expect(canCompleteSave(defaults, false, true)).toBe(true);
  });
});


describe('public choice', () => {
  it('defaults to public and remembers the last choice', () => {
    const store = storage(null);
    expect(readPublicChoice()).toBe(true);
    writePublicChoice(false);
    expect(store.setItem).toHaveBeenCalledWith('filmstrip.savePublic', 'false');
    storage('false');
    expect(readPublicChoice()).toBe(false);
    storage('"no"');
    expect(readPublicChoice()).toBe(true);
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked'); } });
    expect(readPublicChoice()).toBe(true);
    expect(() => writePublicChoice(false)).not.toThrow();
  });
  it('starts an existing album photo from its own value instead of the remembered one', () => {
    const remembered = vi.fn(() => true);
    expect(initialPublicChoice(false, remembered)).toBe(false);
    expect(remembered).not.toHaveBeenCalled();
    expect(initialPublicChoice(undefined, remembered)).toBe(true);
    expect(initialPublicChoice(undefined, () => false)).toBe(false);
  });
});
