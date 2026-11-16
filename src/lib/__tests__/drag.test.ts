import { expect, it, vi } from 'vitest';
import { preventFileNavigation } from '@/lib/drag';

it('prevents browser navigation for file drops while allowing other drags', () => {
  const preventDefault = vi.fn();
  preventFileNavigation({ dataTransfer: { types: ['Files'] }, preventDefault } as unknown as DragEvent);
  expect(preventDefault).toHaveBeenCalledOnce();
  preventFileNavigation({ dataTransfer: { types: ['text/plain'] }, preventDefault } as unknown as DragEvent);
  expect(preventDefault).toHaveBeenCalledOnce();
});
