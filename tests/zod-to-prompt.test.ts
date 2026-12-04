import { describe, it, expect } from 'vitest'
import { z, type ZodTypeAny } from 'zod'
import * as z4 from 'zod/v4'
import { zodToPrompt } from '../src/structured/zod-to-prompt'

describe('zodToPrompt', () => {
  it('describes a flat object', () => {
    const schema = z.object({ name: z.string(), age: z.number() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"name": "string"')
    expect(prompt).toContain('"age": number')
  })

  it('describes nested objects', () => {
    const schema = z.object({ user: z.object({ id: z.number() }) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"user"')
    expect(prompt).toContain('"id": number')
  })

  it('describes arrays', () => {
    const schema = z.object({ tags: z.array(z.string()) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"tags": ["string"]')
  })

  // Bug fix: ZodOptional is T | undefined (field may be omitted), NOT T | null
  it('describes optional fields as omittable, not null', () => {
    const schema = z.object({ bio: z.string().optional() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('optional')
    expect(prompt).not.toContain('"bio": "string" | null')
  })

  // ZodNullable is T | null — semantically distinct from optional
  it('describes nullable fields as | null', () => {
    const schema = z.object({ bio: z.string().nullable() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"bio": "string" | null')
  })

  it('describes enum fields', () => {
    const schema = z.object({ role: z.enum(['admin', 'user']) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"admin"')
    expect(prompt).toContain('"user"')
  })

  it('describes boolean fields', () => {
    const schema = z.object({ active: z.boolean() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"active": boolean')
  })

  it('describes null fields', () => {
    const schema = z.object({ deleted: z.null() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"deleted": null')
  })

  it('describes literal fields', () => {
    const schema = z.object({ type: z.literal('user') })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"type": "user"')
  })

  it('describes numeric literal fields', () => {
    const schema = z.object({ version: z.literal(1) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"version": 1')
  })

  it('describes union fields', () => {
    const schema = z.object({ id: z.union([z.string(), z.number()]) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"string" | number')
  })

  it('describes fields with defaults as their inner type', () => {
    const schema = z.object({ lang: z.string().default('en') })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"lang": "string"')
  })

  // Branch: unrecognized schema type falls back to 'unknown'
  it('returns "unknown" for schema types JSON cannot represent, like ZodMap', () => {
    const schema = z.object({ ref: z.map(z.string(), z.number()) })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"ref": unknown')
  })

  it('starts with the instruction line', () => {
    const schema = z.object({ x: z.string() })
    expect(zodToPrompt(schema)).toMatch(/^Return ONLY valid JSON/)
  })

  it('describes refined and transformed fields by their input type', () => {
    const schema = z.object({
      name: z.string().refine(s => s.length > 0),
      count: z.number().transform(String),
      trimmed: z.preprocess(v => v, z.string()),
    })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"name": "string"')
    expect(prompt).toContain('"count": number')
    expect(prompt).toContain('"trimmed": "string"')
  })

  it('describes records, tuples and dates', () => {
    const schema = z.object({ scores: z.record(z.number()), pair: z.tuple([z.string(), z.number()]), at: z.date() })
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"scores": { [key: string]: number }')
    expect(prompt).toContain('"pair": ["string", number]')
    expect(prompt).toContain('"at": "ISO 8601 date string"')
  })

  it('describes discriminated unions', () => {
    const schema = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('a'), a: z.string() }),
      z.object({ kind: z.literal('b'), b: z.number() }),
    ])
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"kind": "a"')
    expect(prompt).toContain('"kind": "b"')
  })

  it('describes native enums without numeric reverse mappings', () => {
    enum Color { Red, Green }
    const prompt = zodToPrompt(z.object({ c: z.nativeEnum(Color), s: z.nativeEnum({ A: 'a', B: 'b' } as const) }))
    expect(prompt).toContain('"c": 0 | 1')
    expect(prompt).toContain('"s": "a" | "b"')
  })

  it('includes .describe() text', () => {
    const prompt = zodToPrompt(z.object({ price: z.number().describe('price in USD') }))
    expect(prompt).toContain('"price": number (price in USD)')
  })

  it('describes zod v4 schemas', () => {
    const schema = z4.object({
      name: z4.string(),
      tags: z4.array(z4.string()),
      role: z4.enum(['admin', 'user']),
      kind: z4.literal('x'),
      bio: z4.string().optional(),
      note: z4.string().nullable(),
      n: z4.number().transform(String),
    })
    const prompt = zodToPrompt(schema as unknown as ZodTypeAny)
    expect(prompt).toContain('"name": "string"')
    expect(prompt).toContain('"tags": ["string"]')
    expect(prompt).toContain('"role": "admin" | "user"')
    expect(prompt).toContain('"kind": "x"')
    expect(prompt).toContain('"bio": "string" (optional, may be omitted)')
    expect(prompt).toContain('"note": "string" | null')
    expect(prompt).toContain('"n": number')
  })
})

describe('zodToPrompt recursive and lazy schemas', () => {
  const recursive = '(recursive: same structure as the enclosing value)'

  it('describes a z.lazy() schema by its inner schema', () => {
    const prompt = zodToPrompt(z.object({ name: z.lazy(() => z.string()) }))
    expect(prompt).toContain('"name": "string"')
  })

  it('stops at the recursion point of a recursive zod v3 schema', () => {
    interface Category { name: string, subcategories: Category[] }
    const Category: z.ZodType<Category> = z.lazy(() => z.object({
      name: z.string(),
      subcategories: z.array(Category),
    }))
    const prompt = zodToPrompt(Category as unknown as ZodTypeAny)
    expect(prompt).toContain('"name": "string"')
    expect(prompt).toContain(`"subcategories": [${recursive}]`)
  })

  it('stops at the recursion point of a zod v4 getter-based recursive schema', () => {
    const Node = z4.object({
      value: z4.number(),
      get next() { return Node.nullable() },
    })
    const prompt = zodToPrompt(Node as unknown as ZodTypeAny)
    expect(prompt).toContain('"value": number')
    expect(prompt).toContain(`"next": ${recursive} | null`)
  })

  it('describes a reused (non-recursive) schema in full every time', () => {
    const Address = z.object({ city: z.string() })
    const prompt = zodToPrompt(z.object({ home: Address, work: Address }))
    expect(prompt).not.toContain(recursive)
    expect(prompt.match(/"city": "string"/g)).toHaveLength(2)
  })
})

describe('zodToPrompt wrapper and catch-all types', () => {
  it('describes z.any() and z.unknown() as any', () => {
    const prompt = zodToPrompt(z.object({ a: z.any(), u: z.unknown() }))
    expect(prompt).toContain('"a": any')
    expect(prompt).toContain('"u": any')
  })

  it('describes a branded schema by its base type', () => {
    expect(zodToPrompt(z.object({ id: z.string().brand('UserId') }))).toContain('"id": "string"')
  })

  it('describes a zod v3 pipe by its input side', () => {
    const schema = z.object({ n: z.string().pipe(z.coerce.number()) })
    expect(zodToPrompt(schema)).toContain('"n": "string"')
  })

  it('describes an intersection as both sides joined with &', () => {
    const schema = z.intersection(z.object({ a: z.string() }), z.object({ b: z.number() }))
    const prompt = zodToPrompt(schema)
    expect(prompt).toContain('"a": "string"')
    expect(prompt).toContain('} & {')
    expect(prompt).toContain('"b": number')
  })
})

describe('zodToPrompt descriptions and constraints', () => {
  const v4 = (schema: unknown): ZodTypeAny => schema as ZodTypeAny

  it('prints a description once when zod v3 copies it into .optional()', () => {
    const prompt = zodToPrompt(z.object({ name: z.string().describe('full name').optional() }))
    expect(prompt).toContain('"name": "string" (full name) (optional, may be omitted)')
    expect(prompt.match(/full name/g)).toHaveLength(1)
  })

  it('still prints a description set on the wrapper itself', () => {
    const prompt = zodToPrompt(z.object({ name: z.string().optional().describe('full name') }))
    expect(prompt.match(/full name/g)).toHaveLength(1)
  })

  it('describes zod v3 string formats and lengths', () => {
    const prompt = zodToPrompt(z.object({
      email: z.string().email(),
      code: z.string().min(2).max(5).regex(/^[A-Z]+$/),
      at: z.string().datetime(),
    }))
    expect(prompt).toContain('"email": "string" (format: email)')
    expect(prompt).toContain('"code": "string" (min length 2; max length 5; pattern /^[A-Z]+$/)')
    expect(prompt).toContain('"at": "string" (format: ISO 8601 date-time)')
  })

  it('describes zod v3 number constraints', () => {
    const prompt = zodToPrompt(z.object({ age: z.number().int().min(0).lt(150), price: z.number().positive() }))
    expect(prompt).toContain('"age": number (integer; >= 0; < 150)')
    expect(prompt).toContain('"price": number (> 0)')
  })

  it('describes zod v3 array lengths', () => {
    expect(zodToPrompt(z.object({ tags: z.array(z.string()).min(1).max(3) })))
      .toContain('"tags": ["string"] (at least 1 items; at most 3 items)')
  })

  it('describes zod v4 string formats, lengths and patterns', () => {
    const prompt = zodToPrompt(v4(z4.object({
      email: z4.email(),
      id: z4.string().uuid(),
      code: z4.string().min(2).max(5).regex(/^[A-Z]+$/),
      at: z4.iso.datetime(),
    })))
    expect(prompt).toContain('"email": "string" (format: email)')
    expect(prompt).toContain('"id": "string" (format: uuid)')
    expect(prompt).toContain('"code": "string" (min length 2; max length 5; pattern /^[A-Z]+$/)')
    expect(prompt).toContain('"at": "string" (format: ISO 8601 date-time)')
  })

  it('describes zod v4 number and array constraints', () => {
    const prompt = zodToPrompt(v4(z4.object({
      age: z4.number().int().min(0).lt(150),
      count: z4.int(),
      tags: z4.array(z4.string()).length(2),
    })))
    expect(prompt).toContain('"age": number (integer; >= 0; < 150)')
    expect(prompt).toContain('"count": number (integer)')
    expect(prompt).toContain('"tags": ["string"] (exactly 2 items)')
  })

  it('does not list transformations as constraints', () => {
    expect(zodToPrompt(z.object({ name: z.string().trim().toLowerCase() }))).toContain('"name": "string"\n')
  })
})
