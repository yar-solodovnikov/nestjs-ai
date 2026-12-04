// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDef = any

/**
 * Normalizes the schema kind across zod versions:
 * v3 stores `_def.typeName` ('ZodObject'), v4 stores `_zod.def.type` ('object').
 */
export function getKind(schema: AnyDef): { kind: string, def: AnyDef } {
  const v4Def = schema?._zod?.def
  if (v4Def?.type) return { kind: String(v4Def.type), def: v4Def }
  const v3Def = schema?._def
  const typeName: string = v3Def?.typeName ?? ''
  return { kind: typeName.replace(/^Zod/, '').toLowerCase(), def: v3Def }
}

/**
 * The schema a wrapper (optional, nullable, default, brand, refine/transform, pipe…) wraps,
 * or undefined when the schema is not a wrapper.
 */
export function innerSchema(kind: string, def: AnyDef): unknown {
  switch (kind) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'catch':
    case 'readonly':
    case 'nonoptional':
      return def.innerType
    case 'branded':
      return def.type
    case 'effects':
      // v3 .refine()/.transform()/z.preprocess()
      return def.schema
    case 'pipeline':
    case 'pipe':
      // v4 .transform() and .pipe(): the input side is what the LLM produces
      return def.in
    default:
      return undefined
  }
}

/** Shape of an object schema: a function in zod v3, an object in v4. */
export function objectShape(def: AnyDef): Record<string, unknown> {
  return (typeof def.shape === 'function' ? def.shape() : def.shape) as Record<string, unknown>
}

/** Element schema of an array: v3 def.type, v4 def.element. */
export function arrayElement(def: AnyDef): unknown {
  return def.element ?? def.type
}
