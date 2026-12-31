import { useTranslations } from "next-intl";

import { SegmentedChoice } from "@/components/ui/segmented-choice";
import type { Role } from "@/lib/roles";

type Props = {
  value: Role;
  onChange: (role: Role) => void;
  disabled?: boolean;
};

export function RolePicker({ value, onChange, disabled }: Props) {
  const t = useTranslations("Users");
  const shell = useTranslations("Shell");
  return (
    <SegmentedChoice
      name="role"
      legend={t("role")}
      value={value}
      options={(["helper", "admin"] as const).map((role) => ({
        value: role,
        label: shell(role),
      }))}
      onChange={onChange}
      disabled={disabled}
      hint={t(value === "admin" ? "adminHint" : "helperHint")}
    />
  );
}
