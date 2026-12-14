/** Capabilities available to a TypeScript app running on the Wand server. */
export interface Runtime {
  readView(name: string): Promise<string>;
  randomUUID(): string;
  /** Open this app's configured database. The deployment owns its path. */
  openDatabase(): SqliteDatabase;
}

export type SqlValue = string | number | null;
type Row = Record<string, unknown>;

export interface SqliteDatabase {
  readonly isTransaction: boolean;
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: SqlValue[]): void;
    get(...params: SqlValue[]): Row | undefined;
    all(...params: SqlValue[]): Row[];
  };
  close(): void;
}
