"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useCallback, useState } from "react";

export type Run = <T>(
  action: () => Promise<T>,
  onAnswer: (answer: T) => void,
  onError: () => void,
) => void;

/** Calls one server action at a time, and says while it is running. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const reset = useCallback(() => setBusy(false), []);

  const run: Run = (action, onAnswer, onError) => {
    setBusy(true);
    startTransition(async () => {
      let done: () => void;
      try {
        const answer = await action();
        done = () => onAnswer(answer);
      } catch (error) {
        // A redirect arrives as an error that Next.js must see.
        unstable_rethrow(error);
        done = onError;
      }
      // Together with the refreshed list.
      startTransition(() => {
        setBusy(false);
        done();
      });
    });
  };

  return { busy, run, reset };
}
