import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { requireAdmin } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as repo from "@/server/repos";

const productSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(3000),
  category: z.string().trim().max(100),
  price: z.coerce.number().min(0).max(1000000),
  image_url: z.string().trim().max(1000).nullable(),
  active: z.boolean(),
  sort_order: z.coerce.number().int().min(0).max(10000),
});
export type Product = z.infer<typeof productSchema> & { id: string };

export const listPublicProducts = createServerFn({ method: "GET" }).handler(async () => {
  try { return await repo.listProducts(getDb(), { onlyActive: true }); } catch (e) { console.error("Products read failed", e); return []; }
});

export const listAllProducts = createServerFn({ method: "GET" }).middleware([requireAuth]).handler(async ({ context }) => {
  requireAdmin(context);
  return (await repo.listProducts(getDb(), { onlyActive: false })) as Product[];
});

export const saveProduct = createServerFn({ method: "POST" }).middleware([requireAuth]).inputValidator((d) => productSchema.parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  try { await repo.saveProductRow(getDb(), data); } catch { throw new Error("שמירת המוצר נכשלה."); }
  return { ok: true };
});

export const deleteProduct = createServerFn({ method: "POST" }).middleware([requireAuth]).inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  await repo.deleteProductRow(getDb(), data.id);
  return { ok: true };
});
