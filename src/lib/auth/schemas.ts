/**
 * Shared by the forms (before sending) and the server actions (before trusting
 * anything). Each issue message is a key under `Auth` in `messages/*.json`.
 */
import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
/** The login service (bcrypt) reads no more than this. */
export const PASSWORD_MAX_BYTES = 72;
// Far above any real value: they only stop huge input reaching the service.
const EMAIL_MAX_LENGTH = 254;
const SIGN_IN_PASSWORD_MAX_LENGTH = 1024;
const TOKEN_HASH_MAX_LENGTH = 256;

export const emailSchema = z
  .string("emailInvalid")
  .trim()
  .toLowerCase()
  .pipe(z.email("emailInvalid").max(EMAIL_MAX_LENGTH, "emailInvalid"));

/** The one-time code in a reset link. */
export const tokenHashSchema = z.string().min(1).max(TOKEN_HASH_MAX_LENGTH);

export const signInSchema = z.object({
  email: emailSchema,
  // Never trimmed: spaces can be part of a password.
  password: z
    .string("passwordMissing")
    .min(1, "passwordMissing")
    .max(SIGN_IN_PASSWORD_MAX_LENGTH, "passwordLong"),
});

export const resetRequestSchema = z.object({ email: emailSchema });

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
