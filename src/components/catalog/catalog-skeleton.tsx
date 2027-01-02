import { useTranslations } from "next-intl";

const BONE = "bg-border block h-4 animate-pulse rounded-lg";

/** The table's shape, for wider screens. */
export function TableSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="glass glass-still overflow-hidden rounded-2xl"
    >
      <div className="bg-muted h-12" />
      {Array.from({ length: 8 }, (_, row) => (
        <div
          key={row}
          className="border-border flex h-17 items-center justify-between gap-4 border-t px-5.5"
        >
          <span className={`${BONE} w-55`} />
          <span className={`${BONE} w-20`} />
          <span className={`${BONE} w-20`} />
          <span className={`${BONE} w-20`} />
        </div>
      ))}
    </div>
  );
}

/** Shown while the catalog is read. */
export function CatalogSkeleton() {
  const t = useTranslations("Shell");
  return (
    <div
      role="status"
      aria-label={t("loading")}
      className="grid grid-cols-[minmax(0,1fr)] gap-4"
    >
      <div className="grid gap-3">
        <div className="flex gap-2 overflow-hidden md:gap-4">
          <div className="flex min-w-0 flex-1 gap-2 overflow-hidden">
            {[0, 1, 2, 3].map((chip) => (
              <span
                key={chip}
                className="bg-card border-border h-12 w-28 shrink-0 animate-pulse rounded-3xl border-[1.5px]"
              />
            ))}
          </div>
          <span className="bg-card border-border h-12 w-12 shrink-0 animate-pulse rounded-3xl border-[1.5px] md:w-34" />
        </div>
        <span className="bg-card border-border h-13 w-31 animate-pulse rounded-lg border-[1.5px]" />
      </div>
      <div className="grid gap-3 md:hidden">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div
            key={row}
            className="glass glass-still h-21 animate-pulse rounded-2xl"
          />
        ))}
      </div>
      <div className="hidden md:block">
        <TableSkeleton />
      </div>
    </div>
  );
}
