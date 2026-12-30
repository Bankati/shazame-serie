import { describe, expect, it, vi } from "vitest";

import { withIdentificationEvents } from "./identification-events";
import type { IdentifyOutcome } from "./identify";
import type { IdentificationRecord } from "./persist";

vi.mock("@/server/env", () => ({ env: {} }));

const IDENTITY = { kind: "user", id: "8b1f3c1e-0000-4000-8000-000000000001", plan: "premium" } as const;
const QUOTA = { plan: "premium", limit: 100, remaining: 99, resetAt: "2026-12-30T23:00:00.000Z" } as const;
const TITLE = { tmdbId: 603, mediaType: "movie", title: "Matrix", year: 1999, posterPath: null, confidence: 95 } as const;
const RECORD: IdentificationRecord = {
  identity: IDENTITY,
  inputKind: "link",
  fingerprint: "link:youtube:dQw4w9WgXcQ",
  source: "ai",
  outcome: "shown",
  counted: true,
  main: { tmdbId: 603, mediaType: "movie", confidence: 95 },
  alternatives: [],
  promptVersion: "link.v1",
  provider: "openai",
  model: "m",
  costMicroEur: 1800,
  latencyMs: 2000,
};
const SHOWN: IdentifyOutcome = {
  ok: true,
  response: { decision: "show", source: "ai", main: TITLE, alternatives: [], quota: QUOTA, identificationId: null },
};

function context() {
  return { identity: IDENTITY, mode: "link" as const, persist: vi.fn(async () => "id-1") };
}

describe("withIdentificationEvents (U29)", () => {
  it("début puis résultat, avec source et coût ; ni compte, ni titre, ni lien (invariants 9 et 10)", async () => {
    const track = vi.fn();
    const ctx = context();
    const outcome = await withIdentificationEvents(ctx, async (persist) => {
      expect(track).toHaveBeenCalledExactlyOnceWith("identification_started", { mode: "link", profile: "premium" });
      expect(await persist(RECORD)).toBe("id-1");
      return SHOWN;
    }, track);

    expect(outcome).toBe(SHOWN);
    expect(ctx.persist).toHaveBeenCalledWith(RECORD);
    expect(track).toHaveBeenLastCalledWith("identification_result", {
      mode: "link",
      profile: "premium",
      outcome: "shown",
      source: "ai",
      counted: true,
      cost_micro_eur: 1800,
      duration_ms: expect.any(Number),
    });
    const sent = JSON.stringify(track.mock.calls);
    for (const secret of [IDENTITY.id, "Matrix", "603", "dQw4w9WgXcQ"]) expect(sent).not.toContain(secret);
  });

  it.each<[IdentifyOutcome, string]>([
    [{ ok: true, response: { ...SHOWN.response, decision: "ask_another_clip", main: null } }, "low_confidence"],
    [{ ok: false, code: "UPSTREAM_ERROR" }, "failed"],
    [{ ok: false, code: "QUOTA_EXCEEDED", quota: QUOTA }, "quota_exceeded"],
    [{ ok: false, code: "AI_PAUSED" }, "ai_paused"],
    [{ ok: false, code: "LINK_NO_CLUES" }, "link_no_clues"],
  ])("sans analyse enregistrée (%#) : %s", async (outcome, name) => {
    const track = vi.fn();
    await withIdentificationEvents(context(), async () => outcome, track);
    expect(track).toHaveBeenLastCalledWith(
      "identification_result",
      expect.objectContaining({ outcome: name, source: "none", counted: false, cost_micro_eur: 0 }),
    );
  });

  it("panne inattendue (base, Redis) : échec mesuré, erreur transmise telle quelle", async () => {
    const track = vi.fn();
    const failure = new Error("base injoignable");
    await expect(withIdentificationEvents(context(), () => Promise.reject(failure), track)).rejects.toBe(failure);
    expect(track).toHaveBeenLastCalledWith("identification_result", expect.objectContaining({ outcome: "failed" }));
    expect(JSON.stringify(track.mock.calls)).not.toContain("injoignable");
  });
});
