import { isBuiltinDesignId, parseStripDesign, type StripDesign } from '@/lib/strip-design';
import { createClient } from '@/lib/supabase/browser';

type Client = ReturnType<typeof createClient>;
interface StripDesignRow { id: string; name: string; design: unknown; sort_order: number }

// 0006 마이그레이션 전 DB에는 strip_designs 테이블이 없다 — 내 디자인 없이 내장 디자인만 쓰고 저장 UI를 막는다.
let tableAvailable = true;
export function stripDesignsAvailable(): boolean { return tableAvailable; }
export function isMissingStripDesignsTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return (candidate.code === '42P01' || candidate.code === 'PGRST205')
    && typeof candidate.message === 'string' && /\bstrip_designs\b/i.test(candidate.message);
}
/** 테이블이 없다는 오류면 이 세션 동안 내 디자인을 끈다. 그 밖의 오류는 그대로 던진다. */
function checkTable(error: unknown): boolean {
  if (isMissingStripDesignsTable(error)) { tableAvailable = false; return false; }
  if (error) throw error;
  return true;
}
function unavailable(): Error { return new Error('띠 디자인 저장을 아직 쓸 수 없습니다.'); }

/** 행 → 디자인. design 칸에는 줄·로고만 두고 id·name은 칸 값을 쓴다. 깨진 행은 null. */
export function stripDesignFromRow(row: StripDesignRow): StripDesign | null {
  if (!row.design || typeof row.design !== 'object' || Array.isArray(row.design)) return null;
  return parseStripDesign({ ...(row.design as Record<string, unknown>), id: row.id, name: row.name });
}
export function stripDesignToRow(design: StripDesign, sortOrder: number): StripDesignRow {
  return { id: design.id, name: design.name, design: { lines: design.lines, logos: design.logos }, sort_order: sortOrder };
}

async function readRows(client: Client): Promise<StripDesignRow[] | null> {
  const { data, error } = await client.from('strip_designs').select('id,name,design,sort_order').order('sort_order', { ascending: true }).order('id', { ascending: true });
  if (!checkTable(error)) return null;
  return (data ?? []) as StripDesignRow[];
}

/** 내 디자인 목록(정렬 순서대로). 테이블이 없으면 빈 목록. 읽을 수 없는 행은 건너뛴다. */
export async function readStripDesigns(): Promise<StripDesign[]> {
  if (!tableAvailable) return [];
  const rows = await readRows(createClient());
  return (rows ?? []).flatMap((row) => { const design = stripDesignFromRow(row); return design ? [design] : []; });
}

function assertSavable(design: StripDesign): StripDesign {
  const parsed = parseStripDesign(design);
  if (!parsed || !parsed.name.trim()) throw new Error('띠 디자인이 올바르지 않습니다.');
  if (isBuiltinDesignId(parsed.id)) throw new Error('내장 디자인은 고칠 수 없습니다. 복제해서 편집해 주세요.');
  return parsed;
}

export async function saveStripDesign(design: StripDesign, sortOrder = 0): Promise<void> {
  const parsed = assertSavable(design);
  if (!tableAvailable) throw unavailable();
  const { error } = await createClient().from('strip_designs').upsert(stripDesignToRow(parsed, sortOrder), { onConflict: 'user_id,id', defaultToNull: false });
  if (!checkTable(error)) throw unavailable();
}

export async function deleteStripDesign(id: string): Promise<void> {
  if (!tableAvailable) throw unavailable();
  const { error } = await createClient().from('strip_designs').delete().eq('id', id);
  if (!checkTable(error)) throw unavailable();
}

/** 백업 복원 — 목록 순서를 정렬 순서로 저장하고, 목록에 없는 디자인은 지운다. 테이블이 없으면 아무것도 하지 않고 false. */
export async function replaceStripDesigns(designs: readonly StripDesign[]): Promise<boolean> {
  if (!tableAvailable) return false;
  const parsed = designs.map(assertSavable);
  const client = createClient();
  const before = await readRows(client);
  if (!before) return false;
  if (parsed.length) {
    const { error } = await client.from('strip_designs').upsert(parsed.map((design, index) => stripDesignToRow(design, index)), { onConflict: 'user_id,id', defaultToNull: false });
    if (!checkTable(error)) return false;
  }
  const keep = new Set(parsed.map((design) => design.id));
  const removed = before.filter((row) => !keep.has(row.id)).map((row) => row.id);
  for (let i = 0; i < removed.length; i += 100) {
    const { error } = await client.from('strip_designs').delete().in('id', removed.slice(i, i + 100));
    if (error) throw error;
  }
  return true;
}

/** 테스트 전용 — 세션 상태를 되돌린다. */
export function resetStripDesignsAvailability(): void { tableAvailable = true; }
