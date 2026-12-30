import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Vrai posthog-node contre un faux serveur PostHog local : on vérifie ce qui part réellement sur le réseau.
const envMock: { NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?: string; NEXT_PUBLIC_POSTHOG_HOST: string; VERCEL_ENV?: string } = {
  NEXT_PUBLIC_POSTHOG_HOST: "",
};
const scheduled: (() => Promise<void>)[] = [];
const after = vi.fn((task: () => Promise<void>) => void scheduled.push(task));

vi.mock("@/server/env", () => ({ env: envMock }));
vi.mock("next/server", () => ({ after }));

type Sent = { event: string; distinct_id: string; timestamp: string; properties: Record<string, unknown> };
const received: Sent[] = [];
let server: Server;

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      const body = JSON.parse((raw[0] === 0x1f ? gunzipSync(raw) : raw).toString("utf8")) as { batch: Sent[] };
      received.push(...body.batch);
      response.setHeader("content-type", "application/json").end('{"status":1}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  envMock.NEXT_PUBLIC_POSTHOG_HOST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  vi.resetModules();
  scheduled.length = 0;
  received.length = 0;
  after.mockClear();
  envMock.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "phc_test";
  envMock.VERCEL_ENV = "preview";
});

afterEach(() => {
  vi.restoreAllMocks();
});

const load = async () => (await import("./product-events")).trackEvent;

describe("trackEvent (U29)", () => {
  it("un événement de chaque type arrive chez PostHog, après la réponse, sans personne identifiée", async () => {
    const trackEvent = await load();
    const before = Date.now();
    trackEvent("identification_started", { mode: "clip", profile: "visitor" });
    trackEvent("identification_result", {
      mode: "clip", profile: "visitor", outcome: "failed", source: "ai", counted: false, cost_micro_eur: 900, duration_ms: 1200,
    });
    trackEvent("watchlist_added", { media_type: "tv", profile: "free" });
    trackEvent("premium_started", { billing_plan: "yearly" });
    const calledAt = Date.now();
    expect(received).toEqual([]);

    // Envoi retardé : l'heure reste celle de l'action.
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const task of scheduled) await task();

    expect(received.map(({ event }) => event)).toEqual([
      "identification_started", "identification_result", "watchlist_added", "premium_started",
    ]);
    for (const sent of received) {
      expect(sent.distinct_id).toBe("system");
      expect(sent.properties).toMatchObject({ environment: "preview", $process_person_profile: false });
      const time = Date.parse(sent.timestamp);
      expect(time).toBeGreaterThanOrEqual(before);
      expect(time).toBeLessThanOrEqual(calledAt);
    }
    expect(received[1]?.properties).toMatchObject({ outcome: "failed", cost_micro_eur: 900 });
  });

  it("sans clé PostHog : rien n'est programmé", async () => {
    delete envMock.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    (await load())("premium_started", { billing_plan: "monthly" });
    expect(after).not.toHaveBeenCalled();
  });

  it("hors d'une requête (`after` refuse) : signalé dans les journaux, jamais d'exception", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    after.mockImplementationOnce(() => {
      throw new Error("after hors requête");
    });
    const trackEvent = await load();
    expect(() => trackEvent("premium_started", { billing_plan: "monthly" })).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("observability.event_not_scheduled"));
  });
});
