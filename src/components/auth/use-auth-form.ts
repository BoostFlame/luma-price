"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useState, type FormEvent } from "react";
import type { z } from "zod";
import { fieldErrors, type FieldErrors } from "@/lib/auth/schemas";

type AnswerState =
  { status: string } | { status: "invalid"; errors: FieldErrors };

/**
 * What the three auth forms share: check the fields before sending, then call
 * the server action. A dropped connection becomes the "error" state instead of
 * crashing the page.
 */
export function useAuthForm<State extends AnswerState>({
  action,
  schema,
  onAnswer,
}: {
  action: (previous: State, formData: FormData) => Promise<State>;
  schema: z.ZodType;
  onAnswer?: (state: State) => void;
}) {
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null);
  const [state, formAction, pending] = useActionState(
    async (previous: State, formData: FormData): Promise<State> => {
      let answer: State;
      try {
        answer = await action(previous, formData);
      } catch (error) {
        // Lets the redirect after a success through.
        unstable_rethrow(error);
        answer = { status: "error" } as State;
      }
      onAnswer?.(answer);
      return answer;
    },
    { status: "idle" } as Awaited<State>,
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const parsed = schema.safeParse(Object.fromEntries(new FormData(form)));
    if (parsed.success) {
      setClientErrors(null);
      return;
    }
    event.preventDefault();
    const errors = fieldErrors(parsed.error);
    setClientErrors(errors);
    const first = Object.keys(errors)[0];
    (form.elements.namedItem(first) as HTMLInputElement | null)?.focus();
  }

  const errors: FieldErrors =
    clientErrors ?? ("errors" in state ? state.errors : {});

  return { state: state as State, formAction, pending, onSubmit, errors };
}
