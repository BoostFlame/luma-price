"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ColumnsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import {
  COLUMNS,
  isChanged,
  isLocked,
  saveColumns,
  toggleColumn,
  USUAL_COLUMNS,
  type Column,
} from "@/lib/catalog/columns";
import { useWide } from "@/lib/use-wide";
import { cn } from "@/lib/utils";

const LABELS = {
  brand: "brand",
  category: "category",
  updated: "updated",
  box: "boxPrice",
  unit: "unitPrice",
} as const;

const ROW =
  "border-border flex min-h-14 w-full items-center justify-between gap-3 border-t py-1.5 text-left text-base font-semibold md:min-h-13";
const SMALL = "text-muted-foreground block text-sm font-normal";

function Switch({ column, columns }: { column: Column; columns: Column[] }) {
  const t = useTranslations("Catalog");
  const on = columns.includes(column);
  const locked = isLocked(columns, column);
  return (
    // aria-disabled, not disabled: the switch keeps the focus.
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-disabled={locked}
      onClick={() => {
        if (!locked) saveColumns(toggleColumn(columns, column));
      }}
      className={cn(
        ROW,
        "focus-visible:outline-ring focus-visible:rounded-sm focus-visible:outline-[3px]",
        !locked && "cursor-pointer",
      )}
    >
      <span>
        {t(LABELS[column])}
        {locked && <span className={SMALL}>{t("keepOne")}</span>}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "h-8 w-13 shrink-0 rounded-full border-2 p-1",
          on ? "border-primary bg-primary" : "border-muted-foreground bg-muted",
          locked && "opacity-50",
        )}
      >
        <span
          className={cn(
            "block size-5 rounded-full transition-transform",
            on ? "bg-primary-foreground translate-x-5" : "bg-muted-foreground",
          )}
        />
      </span>
    </button>
  );
}

/** Picks what the list shows. A dot says it isn't the usual choice. */
export function ColumnsButton({ columns }: { columns: Column[] }) {
  const t = useTranslations("Catalog");
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const title = t(wide ? "columns" : "details");
  const changed = isChanged(columns);

  return (
    <Panel
      open={open}
      onOpenChange={setOpen}
      title={title}
      align="end"
      trigger={
        <button
          type="button"
          aria-label={changed ? `${title}, ${t("changed")}` : title}
          className={cn(
            "focus-visible:outline-ring relative inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-3xl border-[1.5px] text-base font-semibold transition-transform focus-visible:outline-[3px] focus-visible:outline-offset-2 active:scale-[0.97] md:pr-4.5 md:pl-3.5",
            open
              ? "bg-accent border-primary text-accent-foreground"
              : "bg-card border-border",
          )}
        >
          <ColumnsIcon size={22} />
          <span className="hidden md:inline">{t("columns")}</span>
          {changed && (
            <span
              aria-hidden="true"
              className="bg-primary border-card absolute -top-0.5 -right-0.5 size-3.5 rounded-full border-2"
            />
          )}
        </button>
      }
    >
      <p className="text-muted-foreground mt-0.5 mb-2 text-[15px]">
        {t("columnsHint")}
      </p>
      <div className={ROW}>
        <span>{t("product")}</span>
        <span className={SMALL}>{t("always")}</span>
      </div>
      {COLUMNS.map((column) => (
        <Switch key={column} column={column} columns={columns} />
      ))}
      <div className="border-border flex gap-2.5 border-t pt-3">
        <Button
          type="button"
          variant="secondary"
          className="border-border bg-card flex-1 border-[1.5px]"
          onClick={() => saveColumns(USUAL_COLUMNS)}
        >
          {t("reset")}
        </Button>
        <Button type="button" className="flex-1" onClick={() => setOpen(false)}>
          {t("done")}
        </Button>
      </div>
    </Panel>
  );
}
