import { useTranslations } from "next-intl";
import {
  AlertIcon,
  ClockIcon,
  LockIcon,
  OfflineIcon,
} from "@/components/icons";
import { Banner } from "@/components/ui/banner";

export type SignInNotice =
  | "ended"
  | "unavailable"
  | "continue"
  | "wrong"
  | "deactivated"
  | "many"
  | "error"
  | "noAccess"
  | "unfinished"
  | null;

type Props = { online: boolean; notice: SignInNotice };

/** The one message above the sign-in buttons. Being offline wins. */
export function SignInBanner({ online, notice }: Props) {
  const t = useTranslations("SignIn");
  const auth = useTranslations("Auth");

  if (!online) {
    return (
      <Banner tone="info" title={auth("offlineTitle")} icon={<OfflineIcon />}>
        {t("offline")}
      </Banner>
    );
  }

  switch (notice) {
    case "wrong":
      return (
        <Banner tone="error" title={t("wrongTitle")} icon={<AlertIcon />}>
          {t("wrong")}
        </Banner>
      );
    case "deactivated":
      return (
        <Banner tone="error" title={t("deactivatedTitle")} icon={<LockIcon />}>
          {t("deactivated")}
        </Banner>
      );
    case "many":
      return (
        <Banner tone="error" title={t("manyTitle")} icon={<ClockIcon />}>
          {t("many")}
        </Banner>
      );
    case "error":
    case "unavailable":
      return (
        <Banner tone="error" title={auth("errorTitle")} icon={<AlertIcon />}>
          {auth("error")}
        </Banner>
      );
    case "ended":
      return (
        <Banner tone="error" title={t("endedTitle")} icon={<LockIcon />}>
          {t("ended")}
        </Banner>
      );
    case "continue":
      return (
        <Banner tone="info" title={t("continueTitle")} icon={<LockIcon />}>
          {t("continue")}
        </Banner>
      );
    case "noAccess":
      return (
        <Banner tone="error" title={t("noAccessTitle")} icon={<LockIcon />}>
          {t("noAccess")}
        </Banner>
      );
    case "unfinished":
      return (
        <Banner tone="error" title={t("unfinishedTitle")} icon={<AlertIcon />}>
          {t("unfinished")}
        </Banner>
      );
    default:
      return null;
  }
}
