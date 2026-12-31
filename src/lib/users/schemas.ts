/** Shared by the Users page forms and its server actions. */
import { z } from "zod";

import { emailSchema } from "@/lib/auth/schemas";

export const roleSchema = z.enum(["admin", "helper"]);

export const addPersonSchema = z.object({
  email: emailSchema,
  role: roleSchema,
});

export const personRoleSchema = z.object({
  personId: z.uuid(),
  role: roleSchema,
});

export const personActiveSchema = z.object({
  personId: z.uuid(),
  active: z.boolean(),
});
