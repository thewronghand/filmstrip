import 'server-only';
import { COVER_ASSET_KEYS, type CoverAssets } from '@/covers/assets';
import { signDownloadUrls } from '@/lib/storage-sign.server';

/** 커버 로고 서명. 첫 화면을 붙잡지 않도록 짧게 기다리고, 실패·초과면 빈 값(커버는 글자로 대신 그린다) */
export async function signCoverAssets(timeoutMs = 800): Promise<CoverAssets> {
  if (!COVER_ASSET_KEYS.length) return {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<CoverAssets>((resolve) => { timer = setTimeout(() => resolve({}), timeoutMs); });
  const work = signDownloadUrls([...COVER_ASSET_KEYS]).then((entries) => Object.fromEntries(entries.map((entry) => [entry.key, entry.url])), () => ({}));
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}
