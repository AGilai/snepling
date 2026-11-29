import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";
import { productSchema } from "@/lib/content-schemas";
import { requireAdmin } from "@/lib/roles";
import { getDb } from "@/server/db";
import * as repo from "@/server/repos";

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
