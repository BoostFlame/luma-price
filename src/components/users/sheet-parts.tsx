import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { EmailText } from "@/components/ui/email-text";

/**
 * Where the approved Users design differs from the shared pieces: 16 px corners
 * on controls, body-size button text, tighter notices and a role picker that
 * doesn't fade while locked. Set here so other screens stay as they are.
 */
export const DESIGN_LOOK = [
  "[&_[data-slot=button]]:rounded-lg",
  "[&_[data-slot=button]]:text-[length:var(--text-size-body)]",
  "[&_input[type=email]]:rounded-lg",
  "[&_[role=alert]]:leading-[1.35]",
  "[&_[role=status]]:leading-[1.35]",
  "[&_fieldset:disabled_label]:opacity-100",
  "[&_fieldset_label]:rounded-lg",
].join(" ");

/** For `t.rich`: the `<b>` around a person's email. */
export function boldEmail(email: string) {
  return function BoldEmail(): ReactNode {
    return (
      <b className="wrap-anywhere">
        <EmailText value={email} />
      </b>
    );
  };
}

export function SmallNote({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground text-center text-[15px]">{children}</p>
  );
}

export function OfflineNote() {
  const t = useTranslations("Users");
  return <SmallNote>{t("offlineForm")}</SmallNote>;
}
