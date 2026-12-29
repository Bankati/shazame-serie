import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/env", () => ({ env: { CRON_SECRET: "secret-de-test-des-crons-32-caracteres" } }));

import { handleSpendConsolidation } from "@/server/ai/spend-consolidation";
import { handleReportImagesPurge } from "@/server/reports/image-retention";

import { runCron } from "./cron-handler";

const EVENTS = { done: "test.done", failed: "test.failed" };
const request = (authorization?: string) =>
  new Request("https://site.example/api/cron/test", { headers: authorization ? { authorization } : undefined });
const authorized = () => request("Bearer secret-de-test-des-crons-32-caracteres");

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runCron", () => {
  it("refuse sans le secret, sans exécuter la tâche", async () => {
    const task = vi.fn(async () => ({ deleted: 1 }));
    expect((await runCron(request(), EVENTS, task)).status).toBe(401);
    expect((await runCron(request("Bearer faux"), EVENTS, task)).status).toBe(401);
    expect(task).not.toHaveBeenCalled();
  });

  it("renvoie le résultat ; une erreur donne 500, sans détail", async () => {
    const ok = await runCron(authorized(), EVENTS, async () => ({ deleted: 3 }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toEqual({ deleted: 3 });

    const failed = await runCron(authorized(), EVENTS, async () => {
      throw new Error("détail interne");
    });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("détail interne");
  });
});

describe("tâches U30", () => {
  it("fermées sans le secret", async () => {
    const purge = vi.fn(async () => ({ reports: 0, images: 0 }));
    const counted = vi.fn(async () => 0);
    expect((await handleReportImagesPurge(request(), purge)).status).toBe(401);
    expect((await handleSpendConsolidation(request(), { counted, consolidate: vi.fn(), now: () => new Date() })).status).toBe(401);
    expect(purge).not.toHaveBeenCalled();
    expect(counted).not.toHaveBeenCalled();
  });

  it("la consolidation vise la journée close à Paris, pas celle en cours", async () => {
    const counted = vi.fn(async () => 5_000);
    const consolidate = vi.fn(async () => true);
    const response = await handleSpendConsolidation(authorized(), { counted, consolidate, now: () => new Date("2027-01-01T04:00:00Z") });
    expect((await response.json()).data).toEqual({ day: "2026-12-31", corrected: true });
    expect(counted).toHaveBeenCalledWith("2026-12-31");
    expect(consolidate).toHaveBeenCalledWith("2026-12-31", 5_000);
  });

  it("aucune dépense comptée : rien n'est écrit", async () => {
    const consolidate = vi.fn(async () => true);
    const response = await handleSpendConsolidation(authorized(), { counted: async () => 0, consolidate, now: () => new Date("2027-01-01T04:00:00Z") });
    expect((await response.json()).data.corrected).toBe(false);
    expect(consolidate).not.toHaveBeenCalled();
  });
});
