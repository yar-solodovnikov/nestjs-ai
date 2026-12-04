import type { ZodTypeAny } from 'zod'
import { type AnyDef, arrayElement, getKind, innerSchema, objectShape } from './zod-kind'

/**
 * Converts a Zod schema to a human-readable description for the LLM prompt.
 * Helps weaker models (Ollama) understand the expected output shape.
 * Supports both zod v3 and zod v4 schemas.
 */
export function zodToPrompt(schema: ZodTypeAny): string {
  return `Return ONLY valid JSON matching this schema:\n${describeSchema(schema, 0, new Set())}`
}

function indent(depth: number): string {
  return '  '.repeat(depth)
}

/** Enum values without the reverse mapping TypeScript adds to numeric enums. */
function enumValues(entries: Record<string, unknown>): unknown[] {
  return Object.entries(entries)
    .filter(([key]) => Number.isNaN(Number(key)))
    .map(([, value]) => value)
}

/**
 * `expanding` holds the schemas on the current path. Recursive schemas (trees, linked lists) refer
 * back to an ancestor through z.lazy() or, in zod v4, a getter in the object shape.
 */
function describeSchema(schema: ZodTypeAny, depth: number, expanding: Set<unknown>): string {
  if (expanding.has(schema)) return '(recursive: same structure as the enclosing value)'
  expanding.add(schema)
  try {
    const base = describeType(schema, depth, expanding)
    const description: string | undefined = (schema as AnyDef)?.description
    if (!description) return base
    // zod v3 copies the description into wrappers (.optional(), .nullable()…): print it once.
    const { kind, def } = getKind(schema)
    const inner = innerSchema(kind, def) as AnyDef
    if (inner?.description === description) return base
    return `${base} (${description})`
  } finally {
    expanding.delete(schema)
  }
}

function withConstraints(base: string, constraints: string[]): string {
  return constraints.length > 0 ? `${base} (${constraints.join('; ')})` : base
}

/** zod v4 keeps each check's settings in `check._zod.def`, v3 keeps them in the check itself. */
function checksOf(def: AnyDef): AnyDef[] {
  return ((def.checks ?? []) as AnyDef[]).map(check => check?._zod?.def ?? check)
}

const STRING_FORMAT_LABELS: Record<string, string> = {
  datetime: 'ISO 8601 date-time',
  date: 'ISO 8601 date (YYYY-MM-DD)',
  time: 'ISO 8601 time',
  duration: 'ISO 8601 duration',
}

function stringFormat(format: string): string {
  return `format: ${STRING_FORMAT_LABELS[format] ?? format}`
}

function stringConstraints(def: AnyDef): string[] {
  const result: string[] = []
  // v4 format schemas (z.email(), z.uuid(), z.iso.datetime()) keep the format on the schema itself.
  if (typeof def.format === 'string') result.push(stringFormat(def.format))
  for (const check of checksOf(def)) {
    // v3: { kind, value, regex }, v4: { check, format, minimum, maximum, length, pattern, prefix… }
    const kind: string = check.kind ?? (check.check === 'string_format' ? check.format : check.check)
    switch (kind) {
      case 'min':
      case 'min_length':
        result.push(`min length ${check.value ?? check.minimum}`)
        break
      case 'max':
      case 'max_length':
        result.push(`max length ${check.value ?? check.maximum}`)
        break
      case 'length':
      case 'length_equals':
        result.push(`length ${check.value ?? check.length}`)
        break
      case 'regex':
        result.push(`pattern ${String(check.regex ?? check.pattern)}`)
        break
      case 'startsWith':
      case 'starts_with':
        result.push(`starts with ${JSON.stringify(check.value ?? check.prefix)}`)
        break
      case 'endsWith':
      case 'ends_with':
        result.push(`ends with ${JSON.stringify(check.value ?? check.suffix)}`)
        break
      case 'includes':
        result.push(`includes ${JSON.stringify(check.value ?? check.includes)}`)
        break
      case 'toLowerCase':
      case 'toUpperCase':
      case 'trim':
      case 'overwrite':
        // transformations, not constraints
        break
      default:
        if (typeof kind === 'string' && kind) result.push(stringFormat(kind))
    }
  }
  return result
}

const INTEGER_FORMATS = new Set(['safeint', 'int32', 'uint32', 'int64', 'uint64'])

function numberConstraints(def: AnyDef): string[] {
  const result: string[] = []
  if (INTEGER_FORMATS.has(def.format)) result.push('integer')
  for (const check of checksOf(def)) {
    const kind: string = check.kind ?? check.check
    switch (kind) {
      case 'int':
        result.push('integer')
        break
      case 'number_format':
        if (INTEGER_FORMATS.has(check.format)) result.push('integer')
        break
      case 'min':
      case 'greater_than':
        result.push(`${check.inclusive ? '>=' : '>'} ${check.value}`)
        break
      case 'max':
      case 'less_than':
        result.push(`${check.inclusive ? '<=' : '<'} ${check.value}`)
        break
      case 'multipleOf':
      case 'multiple_of':
        result.push(`multiple of ${check.value}`)
        break
    }
  }
  return [...new Set(result)]
}

function arrayConstraints(def: AnyDef): string[] {
  const result: string[] = []
  // v3 keeps the length limits on the def
  if (def.minLength) result.push(`at least ${def.minLength.value} items`)
  if (def.maxLength) result.push(`at most ${def.maxLength.value} items`)
  if (def.exactLength) result.push(`exactly ${def.exactLength.value} items`)
  for (const check of checksOf(def)) {
    if (check.check === 'min_length') result.push(`at least ${check.minimum} items`)
    else if (check.check === 'max_length') result.push(`at most ${check.maximum} items`)
    else if (check.check === 'length_equals') result.push(`exactly ${check.length} items`)
  }
  return result
}

function describeType(schema: ZodTypeAny, depth: number, expanding: Set<unknown>): string {
  const { kind, def } = getKind(schema)
  const child = (s: unknown): string => describeSchema(s as ZodTypeAny, depth, expanding)

  switch (kind) {
    case 'object': {
      const fields = Object.entries(objectShape(def))
        .map(([key, val]) => `${indent(depth + 1)}${JSON.stringify(key)}: ${describeSchema(val as ZodTypeAny, depth + 1, expanding)}`)
        .join(',\n')
      return `{\n${fields}\n${indent(depth)}}`
    }
    case 'array':
      return withConstraints(`[${child(arrayElement(def))}]`, arrayConstraints(def))
    case 'tuple':
      return `[${(def.items as unknown[]).map(child).join(', ')}]`
    case 'record':
      return `{ [key: string]: ${child(def.valueType)} }`
    case 'optional':
      return `${child(def.innerType)} (optional, may be omitted)`
    case 'nullable':
      return `${child(def.innerType)} | null`
    case 'intersection':
      return `${child(def.left)} & ${child(def.right)}`
    case 'union':
    case 'discriminatedunion':
      return (def.options as unknown[]).map(child).join(' | ')
    case 'enum': {
      // v3: def.values (array), v4: def.entries (object)
      const values = Array.isArray(def.values) ? def.values : enumValues(def.entries)
      return values.map((v: unknown) => JSON.stringify(v)).join(' | ')
    }
    case 'nativeenum':
      return enumValues(def.values).map(v => JSON.stringify(v)).join(' | ')
    case 'literal': {
      // v3: def.value, v4: def.values (array)
      const values: unknown[] = Array.isArray(def.values) ? def.values : [def.value]
      return values.map(v => JSON.stringify(v)).join(' | ')
    }
    case 'string': return withConstraints('"string"', stringConstraints(def))
    case 'number': return withConstraints('number', numberConstraints(def))
    case 'boolean': return 'boolean'
    case 'null': return 'null'
    // runWithRetry turns ISO strings into Date objects before validation, so z.date() works.
    case 'date': return '"ISO 8601 date string"'
    case 'lazy':
      return child(def.getter())
    case 'any':
    case 'unknown':
      return 'any'
    default: {
      const inner = innerSchema(kind, def)
      return inner ? child(inner) : 'unknown'
    }
  }
}
