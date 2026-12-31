/** A long address wraps before "." and "@" rather than in the middle of a word. */
export function EmailText({ value }: { value: string }) {
  return value.split(/(?=[.@])/).map((part, index) => (
    <span key={index}>
      {index > 0 && <wbr />}
      {part}
    </span>
  ));
}
