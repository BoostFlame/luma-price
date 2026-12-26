/**
 * Shared by the forms (before sending) and the server actions (before trusting
 * anything). Each issue message is a key under `Auth` in `messages/*.json`.
 */
import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
/** The login service (bcrypt) reads no more than this. */
export const PASSWORD_MAX_BYTES = 72;

const email = z
  .string("emailInvalid")
  .trim()
  .toLowerCase()
  .pipe(z.email("emailInvalid"));

export const signInSchema = z.object({
  email,
  // Never trimmed: spaces can be part of a password.
  password: z.string("passwordMissing").min(1, "passwordMissing"),
});

export const resetRequestSchema = z.object({ email });

const bothStrings = z.object({ password: z.string(), repeat: z.string() });

export const newPasswordSchema = z
  .object({
    password: z
      .string("passwordShort")
      .min(PASSWORD_MIN_LENGTH, "passwordShort")
      .refine(
        (value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES,
        "passwordLong",
      ),
    repeat: z.string("passwordMismatch"),
  })
  .refine((value) => value.password === value.repeat, {
    message: "passwordMismatch",
    path: ["repeat"],
    // Also report it while the first field has its own problem.
    when: (payload) => bothStrings.safeParse(payload.value).success,
  });

export type FieldError =
  | "emailInvalid"
  | "passwordMissing"
  | "passwordShort"
  | "passwordLong"
  | "passwordMismatch";

export type FieldErrors = Partial<Record<string, FieldError>>;

/** `{ field: messageKey }`, keeping the first problem of each field. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    errors[String(issue.path[0])] ??= issue.message as FieldError;
  }
  return errors;
}
