"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState } from "react";
import type { FormState } from "../_actions/util";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const PendingContext = createContext(false);

/**
 * A form bound to a server action that returns `{ error }` / `{ message }`.
 * Submits via onSubmit (not the `action` prop) so React does not clear the inputs when
 * validation fails; successful creates usually redirect from the server.
 */
export function ActionForm({
  action,
  children,
  className = "flex flex-col gap-4",
  resetOnSuccess = false,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (resetOnSuccess && state?.message) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <PendingContext.Provider value={pending}>
      <form
        ref={ref}
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
          const fd = new FormData(e.currentTarget, submitter);
          startTransition(() => formAction(fd));
        }}
      >
        {children}
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        {state?.message && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.message}</p>}
      </form>
    </PendingContext.Provider>
  );
}

const VARIANT = {
  primary: "bg-gray-900 text-white hover:bg-gray-800",
  secondary: "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
} as const;

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  name,
  value,
}: {
  children: React.ReactNode;
  variant?: keyof typeof VARIANT;
  size?: "sm" | "md";
  name?: string;
  value?: string;
}) {
  const pending = useContext(PendingContext);
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors disabled:opacity-50 ${
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-4 py-2 text-sm"
      } ${VARIANT[variant]}`}
    >
      {children}
    </button>
  );
}

/** Two-step destructive button: the first click arms it, the second submits. */
export function ConfirmButton({ children, confirmLabel = "Точно? Нажмите ещё раз" }: { children: React.ReactNode; confirmLabel?: string }) {
  const pending = useContext(PendingContext);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (!armed) {
          e.preventDefault();
          setArmed(true);
        }
      }}
      className={`inline-flex items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
        armed ? "border-red-600 bg-red-600 text-white" : "border-red-200 text-red-700 hover:bg-red-50"
      }`}
    >
      {pending ? "…" : armed ? confirmLabel : children}
    </button>
  );
}

/** Select that submits its form as soon as the value changes (e.g. attendance status). */
export function AutoSubmitSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

/** Date field that submits its form as soon as a date is picked (e.g. the schedule's day). */
export function AutoSubmitDate(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input type="date" {...props} onChange={(e) => { if (e.currentTarget.value) e.currentTarget.form?.requestSubmit(); }} />;
}
