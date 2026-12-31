"use client";

import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";

import { CheckIcon, PlusIcon, UsersIcon } from "@/components/icons";
import { MessageCard } from "@/components/shell/message-card";
import { Banner } from "@/components/ui/banner";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import type { Role } from "@/lib/roles";
import { useOnline } from "@/lib/use-online";
import { setPersonActive, setPersonRole } from "@/lib/users/actions";
import { isLastAdmin, type Person } from "@/lib/users/person";
import { cn } from "@/lib/utils";

import { AddPersonForm, PersonAdded } from "./add-person-sheet";
import { PersonRow } from "./person-row";
import { ConfirmDeactivate, PersonDetails, type Failure } from "./person-sheet";
import { boldEmail, DESIGN_LOOK } from "./sheet-parts";
import { useSave } from "./use-save";

type Sheet =
  | { kind: "add" }
  | { kind: "added"; email: string; role: Role }
  | { kind: "person" | "confirm"; id: string; failure: Failure };

/** What the banner above the list says after a save. */
type Notice = { kind: "roleSaved" | "off" | "on"; email: string; role: Role };

const NOTICE_TITLE = {
  roleSaved: "roleSavedTitle",
  off: "offTitle",
  on: "onTitle",
} as const;

type Props = { people: Person[]; ownId: string; locale: Locale };

export function UsersPanel({ people, ownId, locale }: Props) {
  const t = useTranslations("Users");
  const pages = useTranslations("AdminPages");
  const shell = useTranslations("Shell");
  const online = useOnline();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const { busy, run, reset } = useSave();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Next.js hides a page it leaves and keeps its state. Come back to it closed.
  useLayoutEffect(
    () => () => {
      setSheet(null);
      setNotice(null);
      reset();
    },
    [reset],
  );

  const open = (next: Sheet, from?: HTMLElement) => {
    if (from) opener.current = from;
    setNotice(null);
    setSheet(next);
  };
  const close = () => setSheet(null);
  const see = (id: string) => open({ kind: "person", id, failure: null });

  const person =
    sheet && "id" in sheet ? people.find((p) => p.id === sheet.id) : undefined;

  function saved(next: Notice) {
    // The row may move, so focus goes to the page's title.
    opener.current = heading.current;
    setNotice(next);
    setSheet(null);
  }

  function saveRole(target: Person, role: Role) {
    const failed = (failure: Failure) =>
      setSheet({ kind: "person", id: target.id, failure });
    failed(null);
    run(
      () => setPersonRole({ personId: target.id, role }, locale),
      ({ status }) => {
        if (status === "saved") {
          saved({ kind: "roleSaved", email: target.email, role });
        } else failed(status === "last-admin" ? "last-admin" : "error");
      },
      () => failed("error"),
    );
  }

  function saveActive(target: Person, active: boolean) {
    const kind = active ? "person" : "confirm";
    setSheet({ kind, id: target.id, failure: null });
    const failed = () => setSheet({ kind, id: target.id, failure: "error" });
    run(
      () => setPersonActive({ personId: target.id, active }, locale),
      ({ status }) => {
        if (status === "saved") {
          const { email, role } = target;
          saved({ kind: active ? "on" : "off", email, role });
        } else if (status === "last-admin") {
          setSheet({ kind: "person", id: target.id, failure: "last-admin" });
        } else failed();
      },
      failed,
    );
  }

  const titles = {
    add: t("add"),
    added: t("addedTitle"),
    person: t("person"),
    confirm: t("confirmTitle"),
  };

  return (
    <section
      data-testid="admin-page"
      className={cn("flex flex-col gap-4", DESIGN_LOOK)}
    >
      <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
        <div>
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-[length:var(--text-size-title)] leading-tight font-bold outline-none"
          >
            {pages("usersTitle")}
          </h1>
          <p className="text-muted-foreground text-[15px]">
            {t("count", { count: people.length })}
          </p>
        </div>
        {online && (
          <Button
            type="button"
            onClick={(event) => open({ kind: "add" }, event.currentTarget)}
            className="min-h-13 w-full gap-2.5 font-bold has-[>svg]:px-5 md:w-auto [&_svg:not([class*='size-'])]:size-5"
          >
            <PlusIcon size={20} />
            {t("add")}
          </Button>
        )}
      </div>

      {notice && (
        <Banner
          tone="info"
          title={t(NOTICE_TITLE[notice.kind])}
          icon={<CheckIcon />}
        >
          {t.rich(notice.kind, {
            email: notice.email,
            role: shell(notice.role),
            b: boldEmail(notice.email),
          })}
        </Banner>
      )}

      <ul className="grid gap-4 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
        {people.map((p) => (
          <PersonRow
            key={p.id}
            person={p}
            own={p.id === ownId}
            onOpen={
              online
                ? (from) =>
                    open({ kind: "person", id: p.id, failure: null }, from)
                : undefined
            }
          />
        ))}
      </ul>

      {people.length === 1 && (
        <MessageCard
          titleAs="h2"
          icon={<UsersIcon size={30} />}
          title={t("onlyYouTitle")}
        >
          {t("onlyYou")}
        </MessageCard>
      )}

      <BottomSheet
        open={sheet !== null}
        onClose={close}
        title={sheet ? titles[sheet.kind] : ""}
        busy={busy}
        returnFocus={() => opener.current}
        className={DESIGN_LOOK}
      >
        {sheet?.kind === "add" && (
          <AddPersonForm
            locale={locale}
            people={people}
            online={online}
            busy={busy}
            run={run}
            onAdded={(email, role) => setSheet({ kind: "added", email, role })}
            onSee={see}
          />
        )}
        {sheet?.kind === "added" && (
          <PersonAdded
            email={sheet.email}
            role={sheet.role}
            onDone={close}
            onAnother={() => open({ kind: "add" })}
          />
        )}
        {sheet?.kind === "person" && person && (
          <PersonDetails
            key={person.id}
            person={person}
            own={person.id === ownId}
            last={isLastAdmin(person, people)}
            online={online}
            busy={busy}
            failure={sheet.failure}
            onSaveRole={(role) => saveRole(person, role)}
            onReactivate={() => saveActive(person, true)}
            onDeactivate={() =>
              setSheet({ kind: "confirm", id: person.id, failure: null })
            }
          />
        )}
        {sheet?.kind === "confirm" && person && (
          <ConfirmDeactivate
            person={person}
            own={person.id === ownId}
            online={online}
            busy={busy}
            failure={sheet.failure}
            onConfirm={() => saveActive(person, false)}
            onCancel={() => see(person.id)}
          />
        )}
      </BottomSheet>
    </section>
  );
}
