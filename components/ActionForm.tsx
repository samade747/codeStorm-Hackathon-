"use client";

import { useSay } from "@/lib/i18n/client";
import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/** A form that keeps what the person typed when the server refuses it, and says why. */
export function ActionForm({ action, children, className, confirm }: {
  action: Action; children: ReactNode; className?: string; confirm?: string;
}) {
  const tr = useSay();
  const [state, dispatch, pending] = useActionState(action, {});
  return tr(
    <form
      action={dispatch}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || (confirm && !window.confirm(confirm))) return;
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => dispatch(data));
      }}
    >
      <fieldset disabled={pending}>{children}</fieldset>
      <p role="status" className={state.error ? "msg msg-error" : "msg msg-ok"}>{state.error ?? state.ok}</p>
    </form>
  );
}
