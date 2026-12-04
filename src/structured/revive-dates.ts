import type { ZodTypeAny } from 'zod'
import { type AnyDef, arrayElement, getKind, innerSchema, objectShape } from './zod-kind'

/**
 * JSON has no date type, so where the schema expects z.date() the LLM returns a string
 * (zodToPrompt asks for ISO 8601). Turns such strings into Date objects, following the schema,
 * so z.date() validates. Strings that are not valid dates are left as they are, and the
 * validation error tells the LLM what went wrong. The input value is not modified.
 */
export function reviveDates(schema: ZodTypeAny, value: unknown): unknown {
  return revive(schema, value, 0)
}

/** Guards against schemas that wrap themselves without consuming the value (z.lazy loops). */
const MAX_UNWRAP_DEPTH = 64

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

function toDate(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date
}

function accepts(schema: AnyDef, value: unknown): boolean {
  try {
    return schema.safeParse?.(value)?.success === true
  } catch {
    // safeParse throws on async refinements; such an option cannot be checked here.
    return false
  }
}

function revive(schema: unknown, value: unknown, unwrapDepth: number): unknown {
  if (value === undefined || value === null || unwrapDepth > MAX_UNWRAP_DEPTH) return value
  const { kind, def } = getKind(schema as AnyDef)
  if (!def) return value
  const sameValue = (s: unknown): unknown => revive(s, value, unwrapDepth + 1)
  const nested = (s: unknown, v: unknown): unknown => revive(s, v, 0)

  switch (kind) {
    case 'date':
      return toDate(value)
    case 'object': {
      if (!isPlainObject(value)) return value
      const shape = objectShape(def)
      const result: Record<string, unknown> = { ...value }
      for (const [key, fieldSchema] of Object.entries(shape)) {
        if (key in value) result[key] = nested(fieldSchema, value[key])
      }
      return result
    }
    case 'array': {
      if (!Array.isArray(value)) return value
      const element = arrayElement(def)
      return value.map(item => nested(element, item))
    }
    case 'tuple': {
      if (!Array.isArray(value)) return value
      const items = def.items as unknown[]
      return value.map((item, i) => (i < items.length ? nested(items[i], item) : def.rest ? nested(def.rest, item) : item))
    }
    case 'record': {
      if (!isPlainObject(value)) return value
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, nested(def.valueType, v)]))
    }
    case 'intersection':
      return revive(def.right, revive(def.left, value, unwrapDepth + 1), unwrapDepth + 1)
    case 'union':
    case 'discriminatedunion': {
      // Like zod itself, the first option that accepts the (revived) value wins: for
      // z.union([z.string(), z.date()]) a date string stays a string.
      for (const option of def.options as AnyDef[]) {
        const revived = sameValue(option)
        if (accepts(option, revived)) return revived
      }
      return value
    }
    case 'lazy':
      return sameValue(def.getter())
    default: {
      const inner = innerSchema(kind, def)
      return inner ? sameValue(inner) : value
    }
  }
}
