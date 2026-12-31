"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { AlertIcon, LockIcon } from "@/components/icons";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Role } from "@/lib/roles";
import type { Person } from "@/lib/users/person";

import { PersonAvatar, PersonChips, PersonIdentity } from "./person-row";
import { RolePicker } from "./role-picker";
import { boldEmail, OfflineNote, SmallNote } from "./sheet-parts";

/** Why the last save didn't happen. */
export type Failure = "error" | "last-admin" | null;

function FailureBanner({ failure }: { failure: Failure }) {
  const t = useTranslations("Users");
  if (!failure) return null;
  const race = failure === "last-admin";
  return (
    <Banner
      tone="error"
      title={t(race ? "raceTitle" : "saveFailedTitle")}
      icon={<AlertIcon />}
    >
      {t(race ? "race" : "saveFailed")}
    </Banner>
  );
}

const prevented = (save: () => void) => (event: FormEvent) => {
  event.preventDefault();
  save();
};

type DetailsProps = {
  person: Person;
  own: boolean;
  last: boolean;
  online: boolean;
  busy: boolean;
  failure: Failure;
  onSaveRole: (role: Role) => void;
  onReactivate: () => void;
  onDeactivate: () => void;
};

export function PersonDetails({
  person,
  own,
  last,
  online,
  busy,
  failure,
  onSaveRole,
  onReactivate,
  onDeactivate,
}: DetailsProps) {
  const t = useTranslations("Users");
  const shell = useTranslations("Shell");
  const [role, setRole] = useState<Role>(person.role);
  const changed = role !== person.role;

  const head = (
    <div className="border-border flex items-center gap-3.5 border-b pb-4.5">
      <PersonAvatar person={person} />
      <div className="min-w-0 flex-1">
        <p>
          <PersonIdentity person={person} own={own} />
        </p>
        <PersonChips person={person} />
      </div>
    </div>
  );

  if (!person.active) {
    return (
      <div className="grid gap-4.5">
        {head}
        <FailureBanner failure={failure} />
        <form onSubmit={prevented(onReactivate)} className="grid gap-2.5">
          <SubmitButton
            pending={busy}
            pendingText={t("reactivating")}
            offline={!online}
          >
            {t("reactivate")}
          </SubmitButton>
          {online ? (
            <SmallNote>
              {t("reactivateHint", { role: shell(person.role) })}
            </SmallNote>
          ) : (
            <OfflineNote />
          )}
        </form>
      </div>
    );
  }

  if (last) {
    return (
      <div className="grid gap-4.5">
        {head}
        <FailureBanner failure={failure} />
        <Banner tone="info" title={t("lastTitle")} icon={<LockIcon />}>
          {t("last")}
        </Banner>
      </div>
    );
  }

  return (
    <div className="grid gap-4.5">
      {head}
      <FailureBanner failure={failure} />
      <form
        onSubmit={prevented(() => {
          if (changed && online && !busy) onSaveRole(role);
        })}
        className="grid gap-4.5"
      >
        <RolePicker
          value={role}
          onChange={setRole}
          disabled={busy || !online}
        />
        {changed && own && (
          <Banner tone="info" title={t("selfRoleTitle")} icon={<AlertIcon />}>
            {t("selfRole")}
          </Banner>
        )}
        <div className="grid gap-2.5">
          <SubmitButton
            pending={busy}
            pendingText={t("saving")}
            offline={!online}
            disabled={!changed}
          >
            {t("saveRole")}
          </SubmitButton>
          {!online && <OfflineNote />}
          {online && changed && !own && <SmallNote>{t("roleNext")}</SmallNote>}
        </div>
      </form>
      {online && !busy && (
        <div className="border-border grid gap-2.5 border-t pt-4.5">
          <Button
            type="button"
            variant="destructive"
            onClick={onDeactivate}
            className="min-h-13 rounded-2xl font-bold whitespace-normal"
          >
            {t("deactivate")}
          </Button>
          {!own && <SmallNote>{t("deactivateHint")}</SmallNote>}
        </div>
      )}
    </div>
  );
}

type ConfirmProps = {
  person: Person;
  own: boolean;
  online: boolean;
  busy: boolean;
  failure: Failure;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDeactivate({
  person,
  own,
  online,
  busy,
  failure,
  onConfirm,
  onCancel,
}: ConfirmProps) {
  const t = useTranslations("Users");
  const b = boldEmail(person.email);
  return (
    <form onSubmit={prevented(onConfirm)} className="grid gap-4.5">
      <FailureBanner failure={failure} />
      {own ? (
        <p>
          {b()}
          <br />
          {t("confirmSelf")}
        </p>
      ) : (
        <>
          <p>{t.rich("confirm", { email: person.email, b })}</p>
          <p className="text-muted-foreground">{t("confirmUndo")}</p>
        </>
      )}
      <div className="grid gap-2.5">
        <SubmitButton
          variant="destructive"
          pending={busy}
          pendingText={t("deactivating")}
          offline={!online}
        >
          {t("confirmYes")}
        </SubmitButton>
        {!busy && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="min-h-13 rounded-2xl"
          >
            {t("cancel")}
          </Button>
        )}
        {!online && <OfflineNote />}
      </div>
    </form>
  );
}
