import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudTestDb } from '@/lib/__tests__/cloud-test-db';

const mocks = vi.hoisted(() => ({ db: null as unknown as CloudTestDb }));
vi.mock('@/lib/supabase/browser', () => ({ createClient: () => mocks.db }));
vi.mock('@/lib/storage-objects', () => ({ uploadObject: vi.fn(), deleteObjectBatches: vi.fn(async () => undefined), downloadObjectsPartial: vi.fn(async () => new Map()) }));

const camera = { id: 'cam', brand: 'Kyocera', model: 'Samurai', lens: '' };
const missingSelect = { table: 'cameras' as const, action: 'select' as const, code: '42703', message: 'column cameras.auto_exposure does not exist' };

beforeEach(() => { vi.resetModules(); mocks.db = new CloudTestDb(); });

describe('camera exposure columns (0005)', () => {
  it('reads and writes the exposure columns when they exist', async () => {
    mocks.db.rows.cameras.push({ ...camera, logo_id: null, auto_exposure: true, aperture_spec: 'F3.5', shutter_spec: '1/60–1/500s' });
    const { readPresets, savePreset, cameraExposureAvailable } = await import('@/lib/presets-repo');
    expect((await readPresets()).cameras[0]).toEqual({ ...camera, autoExposure: true, apertureSpec: 'F3.5', shutterSpec: '1/60–1/500s' });
    await savePreset('cameras', { ...camera, autoExposure: true, apertureSpec: 'F4' });
    expect(mocks.db.events.find((event) => event.action === 'upsert')!.input).toMatchObject({ auto_exposure: true, aperture_spec: 'F4', shutter_spec: '' });
    expect(cameraExposureAvailable()).toBe(true);
  });

  it('reads and writes without the columns on a DB before 0005', async () => {
    mocks.db.rows.cameras.push({ ...camera, logo_id: null });
    mocks.db.fault = missingSelect;
    const { readPresets, savePreset, replacePresets, cameraExposureAvailable } = await import('@/lib/presets-repo');
    expect((await readPresets()).cameras).toEqual([camera]);
    expect(cameraExposureAvailable()).toBe(false);
    const selects = mocks.db.events.filter((event) => event.table === 'cameras' && event.action === 'select');
    expect(selects.map((event) => event.columns.includes('auto_exposure'))).toEqual([true, false]);
    await savePreset('cameras', { ...camera, autoExposure: true, apertureSpec: 'F3.5' });
    await replacePresets({ cameras: [{ ...camera, autoExposure: true }], films: [], logos: [] });
    for (const event of mocks.db.events.filter((item) => item.table === 'cameras' && item.action === 'upsert')) {
      for (const row of Array.isArray(event.input) ? event.input : [event.input]) expect(row).not.toHaveProperty('auto_exposure');
    }
  });

  it('retries a preset write without the columns', async () => {
    mocks.db.fault = { table: 'cameras', action: 'upsert', code: 'PGRST204', message: "Could not find the 'auto_exposure' column of 'cameras' in the schema cache" };
    const { savePreset, cameraExposureAvailable } = await import('@/lib/presets-repo');
    await savePreset('cameras', { ...camera, autoExposure: true });
    const writes = mocks.db.events.filter((event) => event.table === 'cameras' && event.action === 'upsert');
    expect(writes).toHaveLength(2);
    expect(writes[0].input).toHaveProperty('auto_exposure', true);
    expect(writes[1].input).not.toHaveProperty('auto_exposure');
    expect(cameraExposureAvailable()).toBe(false);
  });

  it('does not treat other missing columns as the exposure columns', async () => {
    mocks.db.fault = { ...missingSelect, message: 'column cameras.other does not exist' };
    const { readPresets, cameraExposureAvailable } = await import('@/lib/presets-repo');
    await expect(readPresets()).rejects.toThrow('other');
    expect(cameraExposureAvailable()).toBe(true);
  });
});
