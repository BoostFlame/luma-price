"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AlertIcon, UsersIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import type { Locale } from "@/i18n/routing";
import type { Role } from "@/lib/roles";
import { addPerson, type AddPersonResult } from "@/lib/users/actions";
import type { Person } from "@/lib/users/person";
import { addPersonSchema } from "@/lib/users/schemas";

import { RolePicker } from "./role-picker";
import { boldEmail, OfflineNote } from "./sheet-parts";
import type { Run } from "./use-save";

type Problem =
  | { kind: "invalid" }
  | { kind: "failed" }
  | { kind: "duplicate"; personId: string | null; active: boolean };

type FormProps = {
  locale: Locale;
  people: Person[];
  online: boolean;
  busy: boolean;
  run: Run;
  onAdded: (email: string, role: Role) => void;
  onSee: (personId: string) => void;
};

export function AddPersonForm({
  locale,
  people,
  online,
  busy,
  run,
  onAdded,
  onSee,
}: FormProps) {
  const t = useTranslations("Users");
  const auth = useTranslations("Auth");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("helper");
  const [problem, setProblem] = useState<Problem | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Back to the email when it was refused. After the render: the field is
  // disabled while saving.
  useEffect(() => {
    if (!busy && problem && problem.kind !== "failed") input.current?.focus();
  }, [busy, problem]);

  function answered(result: AddPersonResult) {
    if (result.status === "added") onAdded(result.email, result.role);
    else if (result.status === "duplicate") {
      setProblem({ ...result, kind: "duplicate" });
    } else if (result.status === "invalid") setProblem({ kind: "invalid" });
    else setProblem({ kind: "failed" });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !online) return;
    const parsed = addPersonSchema.safeParse({ email, role });
    if (!parsed.success) return setProblem({ kind: "invalid" });
    setProblem(null);
    run(
      () => addPerson(parsed.data, locale),
      answered,
      () => setProblem({ kind: "failed" }),
    );
  }

  const duplicate = problem?.kind === "duplicate" ? problem : null;
  const error =
    problem?.kind === "invalid"
      ? auth("emailInvalid")
      : duplicate
        ? t(duplicate.active ? "duplicate" : "duplicateOff")
        : undefined;
  const known = people.find((person) => person.id === duplicate?.personId);

  return (
    <form onSubmit={submit} noValidate className="grid gap-4.5">
      {problem?.kind === "failed" && (
        <Banner tone="error" title={t("addFailedTitle")} icon={<AlertIcon />}>
          {t("addFailed")}
        </Banner>
      )}
      <div>
        <TextField
          ref={input}
          // Not "email": a page Next.js keeps hidden may already use that id.
          name="person-email"
          type="email"
          inputMode="email"
          label={t("email")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setProblem(null);
          }}
          disabled={busy}
          hint={t("emailHint")}
          error={error}
        />
        {known && (
          <button
            type="button"
            onClick={() => onSee(known.id)}
            className="text-primary focus-visible:outline-ring min-h-11 cursor-pointer text-left font-bold underline underline-offset-4 focus-visible:outline-[3px]"
          >
            {t("seePerson")}
          </button>
        )}
      </div>
      <RolePicker value={role} onChange={setRole} disabled={busy} />
      <p className="text-[15px]">{t("noEmail")}</p>
      <div className="grid gap-2.5">
        <SubmitButton
          pending={busy}
          pendingText={t("adding")}
          offline={!online}
        >
          {t("submitAdd")}
        </SubmitButton>
        {!online && <OfflineNote />}
      </div>
    </form>
  );
}

type AddedProps = {
  email: string;
  role: Role;
  onDone: () => void;
  onAnother: () => void;
};

/** No email is sent, so the Admin has to tell the person. */
export function PersonAdded({ email, role, onDone, onAnother }: AddedProps) {
  const t = useTranslations("Users");
  const shell = useTranslations("Shell");
  return (
    <div className="grid gap-4.5">
      <p>
        {t.rich("added", { email, role: shell(role), b: boldEmail(email) })}
      </p>
      <div className="bg-accent text-accent-foreground flex gap-3 rounded-2xl px-4 py-3.5 text-base leading-[1.35]">
        <span className="mt-px shrink-0">
          <UsersIcon />
        </span>
        <div>
          <strong className="mb-2 block">{t("tellTitle")}</strong>
          <ol className="grid list-decimal gap-1.5 pl-5">
            <li>{t("tellOpen")}</li>
            <li>{t("tellGoogle")}</li>
            <li>{t("tellAccount")}</li>
          </ol>
        </div>
      </div>
      <div className="grid gap-2.5">
        <Button type="button" onClick={onDone} className="min-h-13 rounded-2xl">
          {t("done")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onAnother}
          className="min-h-13 rounded-2xl whitespace-normal"
        >
          {t("addAnother")}
        </Button>
      </div>
    </div>
  );
}
