/** Checks an agent's answer against its file in local-agents/schemas/. */
export type Schema = {
  type?: string | string[];
  enum?: unknown[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: Schema;
  minItems?: number;
  minLength?: number;
  minimum?: number;
  pattern?: string;
};
const KNOWN = new Set([
  "type",
  "enum",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "minLength",
  "minimum",
  "pattern",
]);

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** Returns what is wrong, one line each. An empty list means the answer fits. */
export function problems(
  schema: Schema,
  value: unknown,
  at = "answer",
): string[] {
  const unknown = Object.keys(schema).filter((key) => !KNOWN.has(key));
  // A rule this checker doesn't know must never be skipped quietly.
  if (unknown.length) throw new Error(`Schema rule not supported: ${unknown}`);
  if (schema.enum && !schema.enum.includes(value))
    return [`${at} must be one of ${schema.enum.join(", ")}`];
  const actual = typeOf(value);
  const types = schema.type ? [schema.type].flat() : [];
  const fits = types.some(
    (type) =>
      type === actual || (type === "integer" && Number.isInteger(value)),
  );
  if (types.length && !fits) return [`${at} must be ${types.join(" or ")}`];

  const found: string[] = [];
  if (typeof value === "string") {
    if (value.trim().length < (schema.minLength ?? 0))
      found.push(`${at} is empty`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value))
      found.push(`${at} has the wrong form`);
  } else if (typeof value === "number") {
    if (value < (schema.minimum ?? -Infinity)) found.push(`${at} is too small`);
  } else if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0))
      found.push(`${at} has too few entries`);
    value.forEach((item, index) => {
      if (schema.items)
        found.push(...problems(schema.items, item, `${at}[${index}]`));
    });
  } else if (actual === "object") {
    const object = value as Record<string, unknown>;
    for (const name of schema.required ?? [])
      if (!Object.hasOwn(object, name)) found.push(`${at}.${name} is missing`);
    for (const [name, item] of Object.entries(object)) {
      const rule = Object.hasOwn(schema.properties ?? {}, name)
        ? schema.properties?.[name]
        : undefined;
      if (rule) found.push(...problems(rule, item, `${at}.${name}`));
      else if (schema.additionalProperties === false)
        found.push(`${at}.${name} isn't expected`);
    }
  }
  return found;
}
