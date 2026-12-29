import { useTranslations } from "next-intl";
import { GoogleLogo } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/utils";

type Props = {
  opening: boolean;
  offline: boolean;
  disabled: boolean;
  onClick: () => void;
};

/** "Continue with Google", in Google's own colors (docs/designs/design-system.md). */
export function GoogleButton({ opening, offline, disabled, onClick }: Props) {
  const t = useTranslations("SignIn");

  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={opening || offline || disabled}
      aria-busy={opening || undefined}
      className={cn(
        "h-auto min-h-14 w-full gap-3 rounded-2xl border text-center text-[length:var(--text-size-body)] font-bold whitespace-normal",
        "border-[#747775] bg-[#FFFFFF] text-[#1F1F1F] hover:bg-[#F8FAFD]",
        "dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#1E1F20]",
        opening && "disabled:opacity-100",
        !opening &&
          offline &&
          "bg-muted text-muted-foreground border-border dark:bg-muted dark:text-muted-foreground dark:border-border disabled:opacity-100",
      )}
    >
      {/* A size class, or Button shrinks the logo to 16 px. */}
      {opening ? <Spinner /> : <GoogleLogo className="size-5" />}
      {opening ? t("googleOpening") : t("google")}
    </Button>
  );
}
