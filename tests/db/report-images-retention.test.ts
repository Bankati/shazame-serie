import { afterAll, afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/server/db/client";
import { purgeReportImages, supabaseRemoveReportImages } from "@/server/reports/image-retention";
import { REPORTS_BUCKET } from "@/server/reports/reports";

import { adminSql, secretClient } from "./helpers";

// Critère de fin de U30 : purge des images de signalement testée avec des données datées artificiellement.
const sql = adminSql();
const db = getDb();
const admin = secretClient();
const bucket = admin.storage.from(REPORTS_BUCKET);
const remove = supabaseRemoveReportImages(admin);
const ids: string[] = [];

async function report(status: string, age: string): Promise<{ id: string; path: string }> {
  const [row] = await sql<{ id: string }[]>`
    insert into public.reports (proposed_tmdb_id, proposed_media_type, images_consent, status, created_at)
    values (603, 'movie', true, ${status}, now() - ${age}::interval) returning id`;
  if (!row) throw new Error("signalement non créé");
  ids.push(row.id);
  const path = `${row.id}/1.jpg`;
  const { error } = await bucket.upload(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: "image/jpeg" });
  if (error) throw error;
  await sql`update public.reports set storage_paths = ${[path]} where id = ${row.id}`;
  return { id: row.id, path };
}

async function state(id: string): Promise<{ paths: number; files: number }> {
  const [row] = await sql<{ paths: number }[]>`select cardinality(storage_paths) as paths from public.reports where id = ${id}`;
  const { data } = await bucket.list(id);
  return { paths: row?.paths ?? -1, files: data?.length ?? -1 };
}

afterEach(async () => {
  if (ids.length > 0) await bucket.remove(ids.map((id) => `${id}/1.jpg`));
  await sql`delete from public.reports where id = any(${ids}::uuid[])`;
  ids.length = 0;
});

afterAll(async () => {
  await sql.end();
});

describe("purgeReportImages", () => {
  it("supprime après la revue ou au bout de 12 mois, garde le reste et les signalements", async () => {
    const gone = [
      await report("reviewed", "1 day"),
      await report("rejected", "1 day"),
      await report("added_to_eval", "13 months"),
      await report("open", "13 months"),
    ];
    const kept = [await report("open", "11 months"), await report("added_to_eval", "11 months")];

    const result = await purgeReportImages(db, remove);
    expect(result.reports).toBeGreaterThanOrEqual(4);
    for (const { id } of gone) expect(await state(id)).toEqual({ paths: 0, files: 0 });
    for (const { id } of kept) expect(await state(id)).toEqual({ paths: 1, files: 1 });

    expect(await purgeReportImages(db, remove)).toEqual({ reports: 0, images: 0 });
  });

  it("stockage en panne : les chemins restent, le passage suivant recommence", async () => {
    const { id } = await report("reviewed", "1 day");
    await expect(
      purgeReportImages(db, async () => {
        throw new Error("panne");
      }),
    ).rejects.toThrow();
    expect(await state(id)).toEqual({ paths: 1, files: 1 });
    await purgeReportImages(db, remove);
    expect(await state(id)).toEqual({ paths: 0, files: 0 });
  });
});
