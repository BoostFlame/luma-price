"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = Omit<ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  /** Sits inside the input, on the right. */
  trailing?: ReactNode;
};

export function TextField({
  name,
  label,
  hint,
  error,
  trailing,
  className,
  ...props
}: Props) {
  const message = error ?? hint;
  const messageId = `${name}-message`;

  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-[15px] font-bold">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          className={cn(
            "border-input bg-card text-foreground disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive focus-visible:outline-ring h-13 w-full rounded-2xl border-[1.5px] px-4 focus-visible:outline-[3px] focus-visible:outline-offset-2 aria-invalid:border-2",
            className,
          )}
          {...props}
        />
        {trailing}
      </div>
      {message && (
        <p
          id={messageId}
          className={cn(
            "mt-1.5 text-[15px]",
            error ? "text-destructive font-semibold" : "text-muted-foreground",
          )}
        >
          {message}
        </p>
      )}
    </div>
  );
}

type PasswordProps = Omit<Props, "type" | "trailing"> & {
  showText: string;
  hideText: string;
  showLabel: string;
  hideLabel: string;
};

export function PasswordField({
  showText,
  hideText,
  showLabel,
  hideLabel,
  ...props
}: PasswordProps) {
  const [shown, setShown] = useState(false);

  return (
    <TextField
      {...props}
      type={shown ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      className="pr-24"
      trailing={
        !props.disabled && (
          <button
            type="button"
            aria-label={shown ? hideLabel : showLabel}
            onClick={() => setShown(!shown)}
            className="text-primary focus-visible:outline-ring absolute top-1 right-1 h-11 min-w-16 cursor-pointer rounded-xl px-3 text-[15px] font-bold focus-visible:outline-[3px]"
          >
            {shown ? hideText : showText}
          </button>
        )
      }
    />
  );
}
