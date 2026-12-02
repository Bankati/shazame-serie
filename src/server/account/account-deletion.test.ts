import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type DeletionDeps, deleteAccount } from "./account-deletion";

const ID = "8b1f3c1e-0000-4000-8000-000000000001";

function deps(overrides: Partial<DeletionDeps> = {}) {
  const calls: string[] = [];
  const d: DeletionDeps = {
    loadSubscription: vi.fn(async () => ({ providerSubscriptionId: "sub_1", status: "active" as const })),
    cancelSubscription: vi.fn(async () => {
      calls.push("cancel");
    }),
    files: {
      list: vi.fn(async (bucket: string, folder: string) => [`${folder}/${bucket}.bin`]),
      remove: vi.fn(async (bucket: string) => {
        calls.push(`remove:${bucket}`);
      }),
    },
    deleteAuthUser: vi.fn(async () => {
      calls.push("auth");
    }),
    ...overrides,
  };
  return { d, calls };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("deleteAccount", () => {
  it("résilie, supprime les fichiers puis l'utilisateur Auth, dans cet ordre", async () => {
    const { d, calls } = deps();
    expect(await deleteAccount(ID, d)).toEqual({ ok: true });
    expect(calls).toEqual(["cancel", "remove:avatars", "remove:exports", "auth"]);
    expect(d.cancelSubscription).toHaveBeenCalledWith("sub_1");
    expect(d.files.remove).toHaveBeenCalledWith("avatars", [`${ID}/avatars.bin`]);
    expect(d.deleteAuthUser).toHaveBeenCalledWith(ID);
  });

  it("Stripe en échec : rien n'est supprimé", async () => {
    const { d, calls } = deps({ cancelSubscription: vi.fn(async () => Promise.reject(new Error("réseau"))) });
    expect(await deleteAccount(ID, d)).toEqual({ ok: false, step: "billing" });
    expect(calls).toEqual([]);
    expect(d.deleteAuthUser).not.toHaveBeenCalled();
  });

  it("abonnement en cours mais paiement non configuré : refus, rien n'est supprimé", async () => {
    const { d } = deps({ cancelSubscription: null });
    expect(await deleteAccount(ID, d)).toEqual({ ok: false, step: "billing" });
    expect(d.deleteAuthUser).not.toHaveBeenCalled();
  });

  it("abonnement déjà résilié ou absent : aucun appel au prestataire", async () => {
    for (const subscription of [null, { providerSubscriptionId: "sub_1", status: "canceled" as const }, { providerSubscriptionId: "sub_1", status: "expired" as const }]) {
      const { d } = deps({ loadSubscription: vi.fn(async () => subscription) });
      expect(await deleteAccount(ID, d)).toEqual({ ok: true });
      expect(d.cancelSubscription).not.toHaveBeenCalled();
    }
  });

  it("aucun fichier : rien à retirer", async () => {
    const { d } = deps({ loadSubscription: vi.fn(async () => null) });
    d.files.list = vi.fn(async () => []);
    expect(await deleteAccount(ID, d)).toEqual({ ok: true });
    expect(d.files.remove).not.toHaveBeenCalled();
  });

  it("stockage ou Auth en échec : l'étape est signalée, l'utilisateur Auth n'est supprimé qu'en dernier", async () => {
    const storage = deps();
    storage.d.files.remove = vi.fn(async () => Promise.reject(new Error("storage")));
    expect(await deleteAccount(ID, storage.d)).toEqual({ ok: false, step: "storage" });
    expect(storage.d.deleteAuthUser).not.toHaveBeenCalled();

    const auth = deps({ deleteAuthUser: vi.fn(async () => Promise.reject(new Error("auth"))) });
    expect(await deleteAccount(ID, auth.d)).toEqual({ ok: false, step: "auth" });
  });
});
