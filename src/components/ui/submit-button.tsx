import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  children: string;
  pendingText: string;
  pending: boolean;
  offline?: boolean;
  disabled?: boolean;
  variant?: "default" | "destructive";
};

export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-5 animate-spin rounded-full border-[3px] border-current border-r-transparent"
    />
  );
}

/** The full-width button of a form, with its sending and offline looks. */
export function SubmitButton({
  children,
  pendingText,
  pending,
  offline = false,
  disabled = false,
  variant = "default",
}: Props) {
  return (
    <Button
      type="submit"
      variant={variant}
      disabled={pending || offline || disabled}
      aria-busy={pending || undefined}
      className={cn(
        // An explicit length: tailwind-merge can mistake a custom size class
        // for a text color and drop the button's own.
        "h-auto min-h-13 w-full rounded-2xl text-center text-[length:var(--text-size-body)] font-bold whitespace-normal",
        pending && "disabled:opacity-100",
        !pending &&
          (offline || disabled) &&
          "bg-muted text-muted-foreground border-border border disabled:opacity-100",
      )}
    >
      {pending && <Spinner />}
      {pending ? pendingText : children}
    </Button>
  );
}
