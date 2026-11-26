import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';
import { BUILTIN_STRIP_DESIGNS, type StripDesign } from '@/lib/strip-design';

const mocks = vi.hoisted(() => ({ db: null as unknown as import('@/lib/__tests__/cloud-test-db').CloudTestDb }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));

import { deleteStripDesign, readStripDesigns, replaceStripDesigns, resetStripDesignsAvailability, saveStripDesign, stripDesignsAvailable } from '@/lib/strip-designs-repo';

const design = (id: string, name = id): StripDesign => ({ ...BUILTIN_STRIP_DESIGNS.film, id, name });
const missingTable = { table: 'strip_designs' as const, action: 'select' as const, code: 'PGRST205', message: "Could not find the table 'public.strip_designs' in the schema cache", status: 404 };

beforeEach(() => { mocks.db = new CloudTestDb(); resetStripDesignsAvailability(); });

describe('strip designs repository', () => {
  it('saves, lists in sort order, and deletes designs with lines and logos in the design column', async () => {
    await saveStripDesign(design('b', '둘째'), 1);
    await saveStripDesign(design('a', '첫째'), 0);
    expect(mocks.db.rows.strip_designs[0]).toEqual({ id: 'b', name: '둘째', design: { lines: BUILTIN_STRIP_DESIGNS.film.lines, logos: BUILTIN_STRIP_DESIGNS.film.logos }, sort_order: 1 });
    expect(await readStripDesigns()).toEqual([design('a', '첫째'), design('b', '둘째')]);
    await deleteStripDesign('a');
    expect((await readStripDesigns()).map((item) => item.id)).toEqual(['b']);
  });
  it('skips unreadable rows and refuses built-in IDs or broken designs', async () => {
    mocks.db.rows.strip_designs.push({ id: 'broken', name: 'x', design: { lines: {}, logos: [] }, sort_order: 0 });
    expect(await readStripDesigns()).toEqual([]);
    await expect(saveStripDesign(design('classic'))).rejects.toThrow();
    await expect(saveStripDesign({ ...design('x'), logos: [] as never[], lines: {} as StripDesign['lines'] })).rejects.toThrow();
    await expect(saveStripDesign(design('x', ' '))).rejects.toThrow();
  });
  it('keeps working with only built-in designs before migration 0006', async () => {
    mocks.db.faults.push(missingTable);
    expect(await readStripDesigns()).toEqual([]);
    expect(stripDesignsAvailable()).toBe(false);
    await expect(saveStripDesign(design('a'))).rejects.toThrow('띠 디자인 저장을 아직 쓸 수 없습니다.');
    expect(await replaceStripDesigns([design('a')])).toBe(false);
    expect(mocks.db.rows.strip_designs).toEqual([]);
  });
  it('reports skipped designs from a backup restore before migration 0006', async () => {
    const { replacePresets } = await import('@/lib/presets-repo');
    expect(await replacePresets({ cameras: [], films: [], logos: [] })).toEqual({ designsSkipped: false, designsFailed: false });
    expect(await replacePresets({ cameras: [], films: [], logos: [], designs: [design('a')] })).toEqual({ designsSkipped: false, designsFailed: false });
    expect(mocks.db.rows.strip_designs.map((row) => row.id)).toEqual(['a']);
    resetStripDesignsAvailability();
    mocks.db.faults.push(missingTable);
    expect(await replacePresets({ cameras: [], films: [], logos: [], designs: [design('b')] })).toEqual({ designsSkipped: true, designsFailed: false });
  });
  it('reports a failed design step as a warning after the presets were replaced', async () => {
    const { replacePresets } = await import('@/lib/presets-repo');
    mocks.db.faults.push({ table: 'strip_designs', action: 'upsert', message: 'denied', code: '42501', status: 403 });
    const result = await replacePresets({ cameras: [{ id: 'cam', brand: 'B', model: 'M', lens: '' }], films: [], logos: [], designs: [design('a')] });
    expect(result).toEqual({ designsSkipped: false, designsFailed: true });
    expect(mocks.db.rows.cameras.map((row) => row.id)).toEqual(['cam']);
  });
  it('rethrows other errors', async () => {
    mocks.db.faults.push({ table: 'strip_designs', action: 'select', message: 'denied', code: '42501', status: 403 });
    await expect(readStripDesigns()).rejects.toThrow('denied');
    expect(stripDesignsAvailable()).toBe(true);
  });
  it('replaces all designs for a backup restore, keeping the backup order', async () => {
    await saveStripDesign(design('old'));
    await saveStripDesign(design('keep', '예전 이름'));
    expect(await replaceStripDesigns([design('keep', '새 이름'), design('new')])).toBe(true);
    expect(await readStripDesigns()).toEqual([design('keep', '새 이름'), design('new')]);
  });
});
