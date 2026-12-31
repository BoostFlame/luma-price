import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { EmailText } from "@/components/ui/email-text";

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
