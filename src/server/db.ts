/**
 * Tiny data layer over ONE DynamoDB table (partition key `pk` = entity type, sort key `sk` = id).
 * The data is small (a handful of spots, products, messages), so "list a type" is a single Query.
 * Business logic takes a `Db`, so it is tested against `memoryDb()` without AWS.
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";

export type Item = Record<string, unknown>;

export class ConflictError extends Error {
  constructor(message = "Item already exists") { super(message); this.name = "ConflictError"; }
}

export interface Db {
  get(type: string, id: string): Promise<Item | null>;
  list(type: string): Promise<Item[]>;
  /** Replaces the whole item. With `ifNotExists` it throws ConflictError instead of overwriting. */
  put(type: string, id: string, data: Item, opts?: { ifNotExists?: boolean }): Promise<void>;
  delete(type: string, id: string): Promise<void>;
}

export function memoryDb(): Db {
  const rows = new Map<string, Item>();
  const key = (t: string, i: string) => `${t}\u0000${i}`;
  return {
    async get(t, i) { const r = rows.get(key(t, i)); return r ? structuredClone(r) : null; },
    async list(t) { return [...rows.entries()].filter(([k]) => k.startsWith(`${t}\u0000`)).map(([, v]) => structuredClone(v)); },
    async put(t, i, data, opts) {
      if (opts?.ifNotExists && rows.has(key(t, i))) throw new ConflictError();
      rows.set(key(t, i), structuredClone(data));
    },
    async delete(t, i) { rows.delete(key(t, i)); },
  };
}

export function dynamoDb(table: string, region?: string): Db {
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient(region ? { region } : {}), { marshallOptions: { removeUndefinedValues: true } });
  const strip = (r: Item): Item => { const { pk: _pk, sk: _sk, ...rest } = r; return rest; };
  return {
    async get(t, i) {
      const r = await doc.send(new GetCommand({ TableName: table, Key: { pk: t, sk: i } }));
      return r.Item ? strip(r.Item) : null;
    },
    async list(t) {
      const out: Item[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const r = await doc.send(new QueryCommand({ TableName: table, KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": t }, ExclusiveStartKey: start }));
        for (const it of r.Items ?? []) out.push(strip(it));
        start = r.LastEvaluatedKey;
      } while (start);
      return out;
    },
    async put(t, i, data, opts) {
      try {
        await doc.send(new PutCommand({ TableName: table, Item: { ...data, pk: t, sk: i }, ...(opts?.ifNotExists ? { ConditionExpression: "attribute_not_exists(pk)" } : {}) }));
      } catch (e) {
        if (e instanceof Error && e.name === "ConditionalCheckFailedException") throw new ConflictError();
        throw e;
      }
    },
    async delete(t, i) { await doc.send(new DeleteCommand({ TableName: table, Key: { pk: t, sk: i } })); },
  };
}

let shared: Db | undefined;
/** The production database. Throws a clear error when the table is not configured. */
export function getDb(): Db {
  if (!shared) {
    const table = process.env["TABLE_NAME"];
    if (!table && process.env["SNEPLING_MEMORY_DB"] === "1") { console.warn("Using the in-memory database (local only; data is lost on restart)"); shared = memoryDb(); return shared; }
    if (!table) throw new Error("TABLE_NAME is not set");
    shared = dynamoDb(table, process.env["AWS_REGION"]);
  }
  return shared;
}
/** Test hook. */
export function setDbForTests(db: Db | undefined) { shared = db; }
