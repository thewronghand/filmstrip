import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('@/lib/download', () => ({ downloadBlob: mocks.downloadBlob }));
import { afterShareOutcome, albumExportAction, bulkExportActions, downloadFilesSequentially, exportPlatform, fileOutputMode, singleExportButtons } from '@/lib/export-platform';

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('export platform', () => {
  it.each([
    ['Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', 'Linux armv8l', 5, 'android'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5, 'ios'],
    ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'iPad', 5, 'ios'],
    // iPadOS 데스크톱 모드
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 'MacIntel', 5, 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 'MacIntel', 0, 'desktop'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131', 'Win32', 10, 'desktop'],
  ] as const)('detects %s', (userAgent, platform, touch, expected) => {
    expect(exportPlatform(userAgent, platform, touch)).toBe(expected);
  });
  it.each([
    // UA에 Android가 없는 데스크톱 사이트 요청: Client Hints 또는 ARM Linux + 터치로 판별
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 'Linux armv8l', 5, '', 'android'],
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 'Linux aarch64', 5, '', 'android'],
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 'Linux x86_64', 1, 'Android', 'android'],
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 'Linux armv8l', 0, '', 'desktop'],
    // ARM 터치 크롬북
    ['Mozilla/5.0 (X11; CrOS aarch64 15917.71.0) Chrome/131', 'Linux aarch64', 10, 'Chrome OS', 'desktop'],
    ['Mozilla/5.0 (X11; CrOS armv7l 15917.71.0) Chrome/131', 'Linux armv8l', 5, '', 'desktop'],
    // 터치 노트북은 데스크톱
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 'Linux x86_64', 10, 'Linux', 'desktop'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131', 'Win32', 10, 'Windows', 'desktop'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131', 'MacIntel', 0, 'macOS', 'desktop'],
  ] as const)('detects Android without an Android UA (%s, %s, %i, %s)', (userAgent, platform, touch, hints, expected) => {
    expect(exportPlatform(userAgent, platform, touch, hints)).toBe(expected);
  });
  it('chooses download, share and ZIP per platform', () => {
    expect(albumExportAction('desktop', 'share')).toBe('download');
    expect(albumExportAction('android', 'save')).toBe('download');
    expect(albumExportAction('android', 'share')).toBe('share');
    expect(albumExportAction('ios', 'save')).toBe('share');
    expect(bulkExportActions('desktop', true)).toEqual(['download']);
    expect(bulkExportActions('android', true)).toEqual(['download', 'share']);
    expect(bulkExportActions('ios', true)).toEqual(['share']);
    // 파일 공유를 지원하지 않으면 공유 버튼 없이 다운로드만
    expect(bulkExportActions('android', false)).toEqual(['download']);
    expect(bulkExportActions('ios', false)).toEqual(['download']);
    expect(singleExportButtons('android', true)).toEqual(['save', 'share']);
    expect(singleExportButtons('android', false)).toEqual(['save']);
    expect(singleExportButtons('ios', true)).toBeNull();
    expect(singleExportButtons('desktop', true)).toBeNull();
    expect(fileOutputMode('desktop', 2)).toBe('zip');
    expect(fileOutputMode('desktop', 1)).toBe('jpeg');
    expect(fileOutputMode('android', 30)).toBe('jpeg');
    expect(fileOutputMode('ios', 30)).toBe('jpeg');
  });
  it('keeps the prepared chunk on cancel and moves on only after a share or download', () => {
    expect(afterShareOutcome('cancelled', true)).toBe('keep');
    expect(afterShareOutcome('cancelled', false)).toBe('keep');
    expect(afterShareOutcome('shared', true)).toBe('next');
    expect(afterShareOutcome('downloaded', true)).toBe('next');
    expect(afterShareOutcome('shared', false)).toBe('clear');
    expect(afterShareOutcome('failed', true)).toBe('clear');
  });
  it('downloads JPEGs one by one with a gap and stops when inactive', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const files = ['a', 'b', 'c'].map((name) => ({ blob: new Blob([name]), name: `${name}.jpg` }));
    let active = true;
    const running = downloadFilesSequentially(files, () => active, 400);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(399);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(2);
    active = false;
    await vi.advanceTimersByTimeAsync(400); await running;
    expect(mocks.downloadBlob.mock.calls.map((call) => call[1])).toEqual(['a.jpg', 'b.jpg']);
  });
});
