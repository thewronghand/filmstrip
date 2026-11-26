import type { Camera, Film, PresetData, StoredLogo } from '@/lib/models';
import { isBuiltinDesignId, parseStripDesign, type StripDesign } from '@/lib/strip-design';

interface BackupLogo { id: string; title: string; sourceUrl: string; dataUrl: string }
/** designs는 띠 디자인이 생긴 뒤의 백업에만 있다(같은 version 1 — 없으면 구버전 백업). */
interface BackupFile { version: 1; cameras: Camera[]; films: Film[]; logos: BackupLogo[]; designs?: StripDesign[] }

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type};base64,${btoa(binary)}`;
}

export async function serializeBackup(data: PresetData): Promise<string> {
  const logos = await Promise.all(data.logos.map(async ({ id, title, sourceUrl, blob }) => ({ id, title, sourceUrl, dataUrl: await blobToDataUrl(blob) })));
  const backup: BackupFile = { version: 1, cameras: data.cameras, films: data.films, logos, ...(data.designs ? { designs: data.designs } : {}) };
  return JSON.stringify(backup, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isText(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function validLogoId(value: unknown): boolean { return value === undefined || isText(value); }
function validateCamera(value: unknown): value is Camera {
  return isRecord(value) && isText(value.id) && isText(value.brand) && isText(value.model) && typeof value.lens === 'string' && validLogoId(value.logoId);
}
// 노출 칸은 옛 백업에 없다 — 없거나 타입이 틀리면 기본값(꺼짐·빈 값)으로 보고, 기본값이면 키를 뺀다
function parseCamera({ id, brand, model, lens, logoId, autoExposure, apertureSpec, shutterSpec }: Camera): Camera {
  const unknownFields: Record<string, unknown> = { autoExposure, apertureSpec, shutterSpec };
  return {
    id, brand, model, lens, ...(logoId ? { logoId } : {}),
    ...(unknownFields.autoExposure === true ? { autoExposure: true } : {}),
    ...(typeof unknownFields.apertureSpec === 'string' && unknownFields.apertureSpec ? { apertureSpec: unknownFields.apertureSpec } : {}),
    ...(typeof unknownFields.shutterSpec === 'string' && unknownFields.shutterSpec ? { shutterSpec: unknownFields.shutterSpec } : {}),
  };
}
function validateFilm(value: unknown): value is Film {
  return isRecord(value) && isText(value.id) && isText(value.brand) && isText(value.name) && typeof value.iso === 'number' && Number.isInteger(value.iso) && value.iso > 0 && value.iso <= 1000000 && validLogoId(value.logoId);
}
function parseLogo(value: unknown): StoredLogo {
  if (!isRecord(value) || !isText(value.id) || !isText(value.title) || !isText(value.sourceUrl) || typeof value.dataUrl !== 'string') throw new Error('로고 정보가 올바르지 않습니다.');
  let source: URL;
  try { source = new URL(value.sourceUrl); } catch { throw new Error('로고 출처가 올바르지 않습니다.'); }
  if (source.protocol !== 'https:' || source.hostname !== 'commons.wikimedia.org') throw new Error('로고 출처는 Wikimedia Commons 주소여야 합니다.');
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.dataUrl);
  if (!match || match[2].length % 4 !== 0) throw new Error('로고 이미지 형식이 올바르지 않습니다.');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const binary = atob(match[2]);
    if (btoa(binary) !== match[2]) throw new Error('invalid base64');
    bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch { throw new Error('로고 이미지 데이터가 올바르지 않습니다.'); }
  return { id: value.id, title: value.title, sourceUrl: value.sourceUrl, blob: new Blob([bytes], { type: match[1] }) };
}
function parseDesign(value: unknown): StripDesign {
  const design = parseStripDesign(value);
  if (!design || !design.name.trim() || isBuiltinDesignId(design.id)) throw new Error('띠 디자인 정보가 올바르지 않습니다.');
  return design;
}
function assertUnique(ids: string[]): void {
  if (new Set(ids).size !== ids.length) throw new Error('중복된 ID가 있습니다.');
}
export function parseBackup(json: string): PresetData {
  let input: unknown;
  try { input = JSON.parse(json); } catch { throw new Error('JSON 파일을 읽을 수 없습니다.'); }
  if (!isRecord(input) || input.version !== 1 || !Array.isArray(input.cameras) || !Array.isArray(input.films) || !Array.isArray(input.logos) || !input.cameras.every(validateCamera) || !input.films.every(validateFilm)) {
    throw new Error('지원하지 않거나 잘못된 백업 파일입니다.');
  }
  const cameras: Camera[] = input.cameras.map(parseCamera);
  const films: Film[] = input.films.map(({ id, brand, name, iso, logoId }: Film) => ({ id, brand, name, iso, ...(logoId ? { logoId } : {}) }));
  const logos = input.logos.map(parseLogo);
  if (input.designs !== undefined && !Array.isArray(input.designs)) throw new Error('지원하지 않거나 잘못된 백업 파일입니다.');
  const designs = input.designs?.map(parseDesign);
  assertUnique(cameras.map((item) => item.id));
  assertUnique(films.map((item) => item.id));
  assertUnique(logos.map((item) => item.id));
  if (designs) assertUnique(designs.map((item) => item.id));
  const logoIds = new Set(logos.map((logo) => logo.id));
  if ([...cameras, ...films].some((item) => item.logoId && !logoIds.has(item.logoId))) throw new Error('참조하는 로고가 백업에 없습니다.');
  return { cameras, films, logos, ...(designs ? { designs } : {}) };
}
