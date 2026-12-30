"use client";

import { Download, Trash2 } from "lucide-react";
import { useActionState, useId, useState } from "react";

import { type DataRightsFailure, deleteAccount, downloadExport } from "@/client/account/data-rights";
import { type FormAction, PasswordField, useRedirect } from "@/components/auth/form-parts";
import { GoogleSubmit } from "@/components/auth/google-submit";
import { Button } from "@/components/ui/button";
import { ACCOUNT_TEXT } from "@/content/fr/account";
import { IDLE_FORM } from "@/shared/form-state";

// « Vos données » (U24, RG15, CDC 13.4) : export et suppression du compte, chacun derrière une confirmation
// d'identité. Compte avec mot de passe : le mot de passe. Compte Google : une connexion de moins de
// 10 minutes ; sinon « Confirmer avec Google », qui ramène ici avec le bon panneau ouvert.

export type DataAction = "export" | "delete";
type ConfirmMethod = "password" | "google";

type Props = {
  method: ConfirmMethod;
  recentSignIn: boolean;
  /** Panneau rouvert au retour de Google (`/compte?confirmer=…`). */
  openOnLoad: DataAction | null;
  googleAction: FormAction;
};

export const CONFIRM_QUERY: Record<DataAction, string> = { export: "export", delete: "suppression" };

export function DataRightsSection({ method, recentSignIn, openOnLoad, googleAction }: Props) {
  const text = ACCOUNT_TEXT.data;
  return (
    <section aria-labelledby="donnees-titre" className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h2 id="donnees-titre" className="text-lg font-semibold text-foreground">
          {text.title}
        </h2>
        <p className="text-sm text-muted-foreground">{text.description}</p>
      </div>
      <ActionPanel action="export" method={method} recentSignIn={recentSignIn} initiallyOpen={openOnLoad === "export"} googleAction={googleAction} />
      <ActionPanel action="delete" method={method} recentSignIn={recentSignIn} initiallyOpen={openOnLoad === "delete"} googleAction={googleAction} />
    </section>
  );
}

type PanelProps = {
  action: DataAction;
  method: ConfirmMethod;
  recentSignIn: boolean;
  initiallyOpen: boolean;
  googleAction: FormAction;
};

function ActionPanel({ action, method, recentSignIn, initiallyOpen, googleAction }: PanelProps) {
  const text = ACCOUNT_TEXT.data;
  const copy = action === "export" ? text.export : text.delete;
  const ids = { panel: useId(), ack: useId(), title: useId() };
  const [open, setOpen] = useState(initiallyOpen);
  const [password, setPassword] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<DataRightsFailure | null>(null);
  const [done, setDone] = useState(false);

  // Google sans connexion récente, ou serveur qui demande une nouvelle connexion : pas de bouton d'envoi.
  const needsGoogle = (method === "google" && !recentSignIn) || failure?.reauth === "google";
  const askPassword = method === "password";

  function close() {
    setOpen(false);
    setPassword("");
    setAcknowledged(false);
    setFailure(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action === "delete" && !acknowledged) {
      setFailure({ message: text.delete.acknowledgeRequired, reauth: null });
      return;
    }
    setPending(true);
    setFailure(null);
    setDone(false);
    const fallback = action === "export" ? text.errors.export_failed : text.errors.delete_failed;
    const outcome = action === "export" ? await downloadExport(password, fallback) : await deleteAccount(password, fallback);
    // Suppression réussie : la page est quittée, l'état reste « en cours » jusqu'au rechargement.
    if (outcome.ok && action === "delete") return;
    setPending(false);
    if (outcome.ok) {
      setDone(true);
      close();
      return;
    }
    setFailure(outcome.failure);
  }

  const Icon = action === "export" ? Download : Trash2;

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 id={ids.title} className="text-base font-semibold text-foreground">
        {copy.title}
      </h3>
      <p className="text-sm text-muted-foreground">{copy.description}</p>
      {done ? (
        <p role="status" className="rounded-md bg-brand-subtle p-3 text-sm text-brand-subtle-foreground">
          {text.export.done}
        </p>
      ) : null}

      {!open ? (
        <Button
          type="button"
          variant={action === "delete" ? "destructive" : "outline"}
          className="h-11 w-full gap-2 px-5 text-base sm:w-fit"
          aria-expanded={false}
          aria-controls={ids.panel}
          onClick={() => {
            setDone(false);
            setOpen(true);
          }}
        >
          <Icon className="size-5" aria-hidden="true" />
          {copy.button}
        </Button>
      ) : (
        <div id={ids.panel} className="flex flex-col gap-4 rounded-md border border-border p-4">
          {needsGoogle ? (
            <GoogleConfirm action={action} googleAction={googleAction} />
          ) : (
            <form onSubmit={submit} aria-labelledby={ids.title} className="flex flex-col gap-4" noValidate>
              {askPassword ? (
                <PasswordField
                  name="password"
                  label={text.identity.passwordLabel}
                  hint={text.identity.passwordHint}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  error={failure && failure.reauth === "password" ? failure.message : undefined}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{text.identity.recentHint}</p>
              )}
              {action === "delete" ? (
                <div className="flex items-start gap-3">
                  <input
                    id={ids.ack}
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(event) => setAcknowledged(event.target.checked)}
                    className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                  <label htmlFor={ids.ack} className="text-sm text-foreground">
                    {text.delete.acknowledge}
                  </label>
                </div>
              ) : null}
              {failure && failure.reauth !== "password" ? (
                <p role="alert" className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
                  {failure.message}
                </p>
              ) : null}
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  type="submit"
                  variant={action === "delete" ? "destructive" : "default"}
                  disabled={pending}
                  aria-disabled={pending}
                  className="h-11 px-5 text-base"
                >
                  {pending ? copy.pending : copy.confirm}
                </Button>
                <Button type="button" variant="ghost" className="h-11 px-5 text-base" disabled={pending} onClick={close}>
                  {text.cancel}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function GoogleConfirm({ action, googleAction }: { action: DataAction; googleAction: FormAction }) {
  const text = ACCOUNT_TEXT.data.identity;
  const [state, formAction] = useActionState(googleAction, IDLE_FORM);
  useRedirect(state);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={`/compte?confirmer=${CONFIRM_QUERY[action]}`} />
      <p className="text-sm text-muted-foreground">{text.googleHint}</p>
      <GoogleSubmit label={text.googleButton} pendingLabel={text.googlePending} />
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
