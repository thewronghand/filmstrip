type Row = Record<string, unknown>;
type Action = 'select' | 'insert' | 'upsert' | 'update' | 'delete';
type Table = 'cameras' | 'films' | 'logos' | 'photos' | 'strip_designs';
type Result = { data: Row[] | Row | null; error: Error | null; status: number };
interface Fault { table: Table; action: Action; afterWrite?: boolean; message: string; status?: number; code?: string }

export class CloudTestDb {
  rows: Record<Table, Row[]> = { cameras: [], films: [], logos: [], photos: [], strip_designs: [] };
  events: { table: Table; action: Action; columns: string; input: Row | Row[] }[] = [];
  fault: Fault | null = null;
  faults: Fault[] = [];
  readGate?: Promise<void>;
  from(table: Table) { return new Query(this, table); }
}

class Query implements PromiseLike<Result> {
  private action: Action = 'select';
  private input: Row | Row[] = {};
  private filters: ((row: Row) => boolean)[] = [];
  private orders: { field: string; ascending: boolean }[] = [];
  private bounds: [number, number] | null = null;
  private columns = '*';
  constructor(private db: CloudTestDb, private table: Table) {}
  select(columns = '*') { this.columns = columns; return this; }
  insert(input: Row | Row[]) { this.action = 'insert'; this.input = input; return this; }
  upsert(input: Row | Row[]) { this.action = 'upsert'; this.input = input; return this; }
  update(input: Row) { this.action = 'update'; this.input = input; return this; }
  delete() { this.action = 'delete'; return this; }
  eq(field: string, value: unknown) { this.filters.push((row) => row[field] === value); return this; }
  is(field: string, value: null) { this.filters.push((row) => (row[field] ?? null) === value); return this; }
  in(field: string, values: unknown[]) { this.filters.push((row) => values.includes(row[field])); return this; }
  order(field: string, options: { ascending: boolean }) { this.orders.push({ field, ascending: options.ascending }); return this; }
  range(start: number, end: number) { this.bounds = [start, end]; return this; }
  private execute(single: 'none' | 'single' | 'maybe' = 'none'): Result {
    const { db, table, action } = this;
    db.events.push({ table, action, columns: this.columns, input: this.input });
    const queuedIndex = db.faults.findIndex((item) => item.table === table && item.action === action);
    const fault = queuedIndex >= 0 ? db.faults.splice(queuedIndex, 1)[0] : db.fault?.table === table && db.fault.action === action ? db.fault : null;
    if (fault === db.fault) db.fault = null;
    if (fault && !fault.afterWrite) return { data: null, error: Object.assign(new Error(fault.message), { code: fault.code }), status: fault.status ?? 400 };
    const matching = (row: Row) => this.filters.every((filter) => filter(row));
    let result = db.rows[table].filter(matching);
    if (action === 'select' && this.orders.length) result.sort((a, b) => {
      for (const order of this.orders) {
        const comparison = String(a[order.field] ?? '').localeCompare(String(b[order.field] ?? ''));
        if (comparison) return order.ascending ? comparison : -comparison;
      }
      return 0;
    });
    if (action === 'select' && this.bounds) result = result.slice(this.bounds[0], this.bounds[1] + 1);
    if (action === 'insert' || action === 'upsert') {
      const input = Array.isArray(this.input) ? this.input : [this.input];
      result = input.map((row) => {
        const index = db.rows[table].findIndex((existing) => existing.id === row.id);
        if (index >= 0) db.rows[table][index] = { ...db.rows[table][index], ...row };
        else db.rows[table].push({ ...row });
        return { ...row };
      });
    } else if (action === 'update') {
      result = result.map((row) => Object.assign(row, this.input));
    } else if (action === 'delete') {
      db.rows[table] = db.rows[table].filter((row) => !matching(row));
    }
    if (fault) return { data: null, error: new Error(fault.message), status: 0 };
    if (single === 'single' && result.length !== 1) return { data: null, error: new Error('not found'), status: 406 };
    return { data: single === 'none' ? result.map((row) => ({ ...row })) : result[0] ? { ...result[0] } : null, error: null, status: 200 };
  }
  maybeSingle() { return Promise.resolve(this.execute('maybe')); }
  single() { return Promise.resolve(this.execute('single')); }
  then<TResult1 = Result, TResult2 = never>(onfulfilled?: ((value: Result) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.action === 'select' ? this.db.readGate : undefined).then(() => this.execute()).then(onfulfilled, onrejected);
  }
}
