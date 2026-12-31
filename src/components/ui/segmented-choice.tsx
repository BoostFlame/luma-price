import { useId, type ReactNode, type Ref } from "react";

import { cn } from "@/lib/utils";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
  /** When the label is in another language than the page. */
  lang?: string;
};

type Props<T extends string> = {
  name: string;
  legend: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  hint?: string;
  /** The checked radio, for moving focus to it. */
  checkedRef?: Ref<HTMLInputElement>;
};

/** A few choices side by side, built on native radio buttons. */
export function SegmentedChoice<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  disabled = false,
  hint,
  checkedRef,
}: Props<T>) {
  const hintId = useId();
  // Radios with the same name form one group across the whole document, and
  // Next.js keeps a page it left in the document. Each copy needs its own name.
  const groupName = `${name}-${useId()}`;

  return (
    <fieldset
      disabled={disabled}
      aria-describedby={hint ? hintId : undefined}
      className="min-w-0"
    >
      <legend className="mb-2 font-bold">{legend}</legend>
      <div className="bg-muted grid auto-cols-fr grid-flow-col gap-1 rounded-[20px] p-1">
        {options.map((option) => (
          <label
            key={option.value}
            lang={option.lang}
            className={cn(
              "has-focus-visible:outline-ring relative flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl text-[15px] font-semibold has-focus-visible:outline-[3px] has-focus-visible:outline-offset-2",
              option.icon ? "min-h-16" : "min-h-12",
              option.value === value && "bg-primary text-primary-foreground",
              disabled && "cursor-default opacity-50",
            )}
          >
            <input
              ref={option.value === value ? checkedRef : undefined}
              type="radio"
              name={groupName}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.icon}
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint && (
        <p id={hintId} className="text-muted-foreground mt-2 text-[15px]">
          {hint}
        </p>
      )}
    </fieldset>
  );
}
