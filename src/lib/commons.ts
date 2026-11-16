export interface LogoCandidate {
  title: string;
  thumbUrl: string;
  sourceUrl: string;
}

interface ImageInfo { thumburl?: string; url?: string; descriptionurl?: string; mime?: string; width?: number }
interface CommonsPage { title?: string; index?: number; imageinfo?: ImageInfo[] }
interface CommonsResponse { query?: { pages?: Record<string, CommonsPage> }; error?: { info?: string } }

async function query(parameters: URLSearchParams): Promise<CommonsResponse> {
  parameters.set('action', 'query');
  parameters.set('format', 'json');
  parameters.set('origin', '*');
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${parameters}`);
  if (!response.ok) throw new Error(`Wikimedia 요청에 실패했습니다. (${response.status})`);
  const data: CommonsResponse = await response.json();
  if (data.error) throw new Error(data.error.info || 'Wikimedia 검색에 실패했습니다.');
  return data;
}

export function defaultLogoSearch(brand: string): string {
  return brand.trim() ? `${brand.trim()} logo` : '';
}

export async function searchLogos(searchTerm: string): Promise<LogoCandidate[]> {
  if (!searchTerm.trim()) throw new Error('로고 검색어를 입력해 주세요.');
  const data = await query(new URLSearchParams({
    generator: 'search', gsrsearch: searchTerm, gsrnamespace: '6', gsrlimit: '24',
    prop: 'imageinfo', iiprop: 'url', iiurlwidth: '400',
  }));
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER))
    .flatMap((page) => {
      const info = page.imageinfo?.[0];
      if (!page.title || !info?.thumburl || !info.descriptionurl) return [];
      return [{ title: page.title, thumbUrl: info.thumburl, sourceUrl: info.descriptionurl }];
    });
}

export async function downloadLogo(candidate: LogoCandidate): Promise<Blob> {
  const data = await query(new URLSearchParams({
    titles: candidate.title, prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '2000',
  }));
  const info = Object.values(data.query?.pages ?? {})[0]?.imageinfo?.[0];
  if (!info) throw new Error('로고 정보를 찾을 수 없습니다.');
  // SVG needs a raster thumbnail. Smaller raster originals should not be enlarged.
  const url = info.mime !== 'image/svg+xml' && info.width && info.width <= 2000 && info.url ? info.url : info.thumburl;
  if (!url) throw new Error('로고 이미지 주소가 없습니다.');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`로고 다운로드에 실패했습니다. (${response.status})`);
  const blob = await response.blob();
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(blob.type)) throw new Error('지원하지 않는 로고 이미지 형식입니다.');
  if (!blob.size) throw new Error('로고 이미지가 비어 있습니다.');
  return blob;
}
