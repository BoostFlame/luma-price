import { useTranslations } from "next-intl";

import { BanIcon, CheckIcon, ChevronRightIcon } from "@/components/icons";
import { EmailText } from "@/components/ui/email-text";
import type { Person } from "@/lib/users/person";
import { cn } from "@/lib/utils";

export function PersonAvatar({ person }: { person: Person }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold max-[374px]:size-10",
        person.active
          ? "bg-accent text-accent-foreground"
          : "bg-muted text-muted-foreground",
      )}
    >
      {(person.fullName || person.email).charAt(0).toUpperCase()}
    </span>
  );
}

/** Full name first, email below; only the email while there is no name. */
export function PersonIdentity({
  person,
  own,
}: {
  person: Person;
  own: boolean;
}) {
  const t = useTranslations("Users");
  const you = own && (
    <span className="text-muted-foreground whitespace-nowrap">
      {" "}
      ({t("you")})
    </span>
  );
  if (!person.fullName) {
    return (
      <>
        <span className="font-bold wrap-anywhere">
          <EmailText value={person.email} />
        </span>
        {you}
      </>
    );
  }
  return (
    <>
      <span className="font-bold wrap-anywhere">{person.fullName}</span>
      {you}
      <span className="text-muted-foreground mt-0.5 block text-[15px] wrap-anywhere">
        <EmailText value={person.email} />
      </span>
    </>
  );
}

const CHIP =
  "inline-flex items-center gap-[5px] rounded-full px-[11px] py-[3px] text-sm font-bold";

export function PersonChips({ person }: { person: Person }) {
  const t = useTranslations("Users");
  const shell = useTranslations("Shell");
  return (
    <span className="mt-[7px] flex flex-wrap gap-1.5">
      <span className={cn(CHIP, "bg-accent text-accent-foreground")}>
        {shell(person.role)}
      </span>
      <span
        className={cn(
          CHIP,
          person.active
            ? "bg-muted text-foreground"
            : "bg-card text-destructive ring-1 ring-current ring-inset",
        )}
      >
        {person.active ? <CheckIcon size={15} /> : <BanIcon size={15} />}
        {t(person.active ? "active" : "inactive")}
      </span>
    </span>
  );
}

type RowProps = {
  person: Person;
  own: boolean;
  /** Missing while offline: the list is then read only. */
  onOpen?: (opener: HTMLElement) => void;
};

const ROW =
  "glass flex h-full min-h-21 w-full items-center gap-3.5 rounded-2xl py-4 pr-3.5 pl-4.5 text-left max-[374px]:gap-2.5 max-[374px]:pr-2 max-[374px]:pl-3";

export function PersonRow({ person, own, onOpen }: RowProps) {
  const inside = (
    <>
      <PersonAvatar person={person} />
      <span className="min-w-0 flex-1">
        <PersonIdentity person={person} own={own} />
        <PersonChips person={person} />
      </span>
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          onClick={(event) => onOpen(event.currentTarget)}
          className={cn(
            ROW,
            "focus-visible:outline-ring cursor-pointer transition-transform hover:-translate-y-0.5 focus-visible:outline-[3px] focus-visible:outline-offset-2 active:scale-[0.985]",
          )}
        >
          {inside}
          <span className="text-muted-foreground shrink-0">
            <ChevronRightIcon size={20} />
          </span>
        </button>
      ) : (
        <div className={ROW}>{inside}</div>
      )}
    </li>
  );
}
