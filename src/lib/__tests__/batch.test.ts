import { describe, expect, it, vi } from 'vitest';
import { runSequential, type BatchStatus } from '@/lib/batch';

describe('sequential image queue', () => {
  it('never decodes or renders two originals concurrently', async () => {
    let active = 0; let maximum = 0;
    const calls: string[] = [];
    const outcomes = await runSequential(['a', 'b', 'c'], async (item) => {
      active += 1; maximum = Math.max(maximum, active); calls.push(`start ${item}`);
      await Promise.resolve();
      active -= 1; calls.push(`end ${item}`);
      return item.toUpperCase();
    }, () => {});
    expect(maximum).toBe(1);
    expect(calls).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(outcomes.map((outcome) => outcome.result)).toEqual(['A', 'B', 'C']);
  });

  it('continues after a render failure and retries failed photos only', async () => {
    const states = new Map<string, BatchStatus>();
    const render = vi.fn(async (item: string) => { if (item === 'b' && render.mock.calls.length <= 2) throw new Error('decode'); return item; });
    const update = (item: string, status: BatchStatus) => states.set(item, status);
    await runSequential(['a', 'b', 'c'], render, update);
    expect([...states.values()]).toEqual(['done', 'failed', 'done']);
    await runSequential(['a', 'b', 'c'].filter((item) => states.get(item) === 'failed'), render, update);
    expect(render.mock.calls.map(([item]) => item)).toEqual(['a', 'b', 'c', 'b']);
    expect([...states.values()]).toEqual(['done', 'done', 'done']);
  });

  it('uploads sequentially and retries only failed album items', async () => {
    const states = new Map<string, BatchStatus>();
    const uploaded: string[] = [];
    let active = 0; let maximum = 0;
    let failedOnce = false;
    const upload = async (item: string) => {
      active += 1; maximum = Math.max(maximum, active);
      try {
        uploaded.push(item); await Promise.resolve();
        if (item === 'b' && !failedOnce) { failedOnce = true; throw new Error('network'); }
        return item;
      } finally { active -= 1; }
    };
    const update = (item: string, status: BatchStatus) => states.set(item, status);
    await runSequential(['a', 'b', 'c'], upload, update);
    expect([...states.values()]).toEqual(['done', 'failed', 'done']);
    await runSequential(['a', 'b', 'c'].filter((item) => states.get(item) === 'failed'), upload, update);
    expect(maximum).toBe(1);
    expect(uploaded).toEqual(['a', 'b', 'c', 'b']);
    expect([...states.values()]).toEqual(['done', 'done', 'done']);
  });
});
