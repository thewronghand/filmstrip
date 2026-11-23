export type BatchStatus = 'waiting' | 'working' | 'done' | 'failed';

export interface BatchOutcome<T, R> { item: T; result?: R; error?: unknown }

/** 한 장의 작업과 정리가 끝난 뒤에만 다음 장을 시작한다. */
export async function runSequential<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
  onStatus: (item: T, status: BatchStatus, result?: R, error?: unknown) => void,
): Promise<BatchOutcome<T, R>[]> {
  const outcomes: BatchOutcome<T, R>[] = [];
  for (const item of items) {
    onStatus(item, 'working');
    try {
      const result = await work(item);
      outcomes.push({ item, result });
      onStatus(item, 'done', result);
    } catch (error) {
      outcomes.push({ item, error });
      onStatus(item, 'failed', undefined, error);
    }
  }
  return outcomes;
}
