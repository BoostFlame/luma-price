import type { Role } from "@/lib/roles";

/** One account on the Users page. Safe to send to the browser of an Admin. */
export type Person = {
  id: string;
  fullName: string | null;
  email: string;
  role: Role;
  active: boolean;
};

/** True when this is the only active Admin. The database enforces the rule. */
export function isLastAdmin(person: Person, people: Person[]): boolean {
  const admins = people.filter((p) => p.active && p.role === "admin");
  return admins.length === 1 && admins[0].id === person.id;
}
