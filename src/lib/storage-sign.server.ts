import 'server-only';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { DOWNLOAD_EXPIRES_IN } from '@/lib/r2-validation';
import { getR2Bucket, getR2Client } from '@/lib/r2.server';

/**
 * 소유자 키의 다운로드 서명 URL. 권한 검사(getAuthorizedUser + ownsStorageKey)는 부르는 쪽 몫이다.
 * /api/storage/download-url과 첫 화면 서버 렌더가 같은 함수를 쓴다. 실패하면 예외를 던진다.
 */
export function signDownloadUrls(keys: string[], disposition?: string): Promise<{ key: string; url: string }[]> {
  return Promise.all(keys.map(async (key) => ({
    key,
    url: await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: getR2Bucket(), Key: key, ResponseContentDisposition: disposition,
      // 표시용(파일명 없음)은 같은 서명 URL을 재사용할 때 브라우저 캐시에서 바로 뜨게 한다. 키는 저장마다 바뀌어 immutable이 안전하다.
      ResponseCacheControl: disposition ? undefined : `private, max-age=${DOWNLOAD_EXPIRES_IN}, immutable` }), { expiresIn: DOWNLOAD_EXPIRES_IN }),
  })));
}
