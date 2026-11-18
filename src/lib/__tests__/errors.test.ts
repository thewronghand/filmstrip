import { expect, it } from 'vitest';
import { describeError } from '@/lib/errors';

it('keeps Korean app errors and hides English library messages', () => {
  expect(describeError(new Error('선택한 로고를 찾을 수 없습니다.'))).toBe('선택한 로고를 찾을 수 없습니다.');
  expect(describeError(new Error('insert or update on table "photos" violates foreign key constraint'), '앨범에 저장하지 못했습니다.')).toBe('앨범에 저장하지 못했습니다.');
  expect(describeError(new TypeError('Failed to fetch'))).toBe('네트워크 요청에 실패했습니다.');
  expect(describeError('x')).toBe('작업을 완료하지 못했습니다.');
});
