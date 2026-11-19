import { loadImage } from '@/lib/download';
import { MAX_OTHER_BYTES } from '@/lib/r2-validation';

export interface LogoCandidate {
  title: string;
  thumbUrl: string;
  sourceUrl: string;
}

interface ImageInfo { thumburl?: string; url?: string; descriptionurl?: string; mime?: string; width?: number }
interface CommonsPage { title?: string; index?: number; imageinfo?: ImageInfo[] }
export interface LogoSearchContinuation { gsroffset: number; continue: string }
export interface LogoSearchPage { candidates: LogoCandidate[]; continuation?: LogoSearchContinuation }
export interface LogoSearchState extends LogoSearchPage { term: string | null }
export const emptyLogoSearch: LogoSearchState = { term: null, candidates: [] };
interface CommonsResponse { query?: { pages?: Record<string, CommonsPage> }; continue?: LogoSearchContinuation; error?: { info?: string } }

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

export function googleLogoSearchUrl(searchTerm: string, brand: string): string {
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(searchTerm.trim() ? searchTerm : defaultLogoSearch(brand))}`;
}

export function updateLogoSearch(previous: LogoSearchState, term: string, page: LogoSearchPage, append: boolean): LogoSearchState {
  if (!append || previous.term !== term) return { term, ...page };
  const candidates = [...previous.candidates];
  const seen = new Set(candidates.map((candidate) => candidate.sourceUrl));
  for (const candidate of page.candidates) {
    if (!seen.has(candidate.sourceUrl)) { candidates.push(candidate); seen.add(candidate.sourceUrl); }
  }
  return { term, candidates, continuation: page.continuation };
}

export async function searchLogos(searchTerm: string, continuation?: LogoSearchContinuation): Promise<LogoSearchPage> {
  if (!searchTerm.trim()) throw new Error('로고 검색어를 입력해 주세요.');
  const data = await query(new URLSearchParams({
    generator: 'search', gsrsearch: searchTerm, gsrnamespace: '6', gsrlimit: '24',
    prop: 'imageinfo', iiprop: 'url', iiurlwidth: '400',
    ...(continuation ? { gsroffset: String(continuation.gsroffset), continue: continuation.continue } : {}),
  }));
  const candidates = Object.values(data.query?.pages ?? {})
    .sort((a, b) => (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER))
    .flatMap((page) => {
      const info = page.imageinfo?.[0];
      if (!page.title || !info?.thumburl || !info.descriptionurl) return [];
      return [{ title: page.title, thumbUrl: info.thumburl, sourceUrl: info.descriptionurl }];
    });
  return { candidates, continuation: data.continue };
}

export function clipboardImage(items: ArrayLike<Pick<DataTransferItem, 'kind' | 'type' | 'getAsFile'>>): File | null {
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

// 래스터는 키우지 않고, 벡터(SVG)는 손실이 없으니 긴 변 2000px에 맞춰 키운다
export function logoDimensions(width: number, height: number, vector = false): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error('이미지 크기를 읽을 수 없습니다.');
  const fit = 2000 / Math.max(width, height);
  const scale = vector ? fit : Math.min(1, fit);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function svgViewBoxSize(text: string): { width: number; height: number } {
  const values = /viewBox\s*=\s*["']([^"']+)["']/i.exec(text)?.[1].trim().split(/[\s,]+/).map(Number);
  return values && values.length === 4 ? { width: values[2], height: values[3] } : { width: 0, height: 0 };
}

export async function prepareUploadedLogo(file: File): Promise<Blob> {
  const type = file.type || (/\.svg$/i.test(file.name) ? 'image/svg+xml' : '');
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'].includes(type)) throw new Error('이미지 파일만 올릴 수 있습니다.');
  if (!file.size || file.size > MAX_OTHER_BYTES) throw new Error('이미지는 20MB 이하여야 합니다.');
  const image = await loadImage(type === file.type ? file : file.slice(0, file.size, type));
  const svg = type === 'image/svg+xml';
  // width/height 없이 viewBox만 있는 SVG는 브라우저에 따라 크기가 0이라 viewBox 비율을 쓴다
  const natural = svg && (!image.naturalWidth || !image.naturalHeight) ? svgViewBoxSize(await file.text()) : { width: image.naturalWidth, height: image.naturalHeight };
  const { width, height } = logoDimensions(natural.width, natural.height, svg);
  if (type !== 'image/svg+xml' && width === image.naturalWidth && height === image.naturalHeight) return file;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 변환하지 못했습니다.');
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob || !blob.size) throw new Error('이미지를 변환하지 못했습니다.');
  if (blob.size > MAX_OTHER_BYTES) throw new Error('이미지는 20MB 이하여야 합니다.');
  return blob;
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
