import { describe, it, expect } from 'vitest'
import { z, type ZodTypeAny } from 'zod'
import * as z4 from 'zod/v4'
import { reviveDates } from '../src/structured/revive-dates'
import { runWithRetry } from '../src/structured/retry-engine'

const ISO = '2026-03-01T10:00:00.000Z'
const v4 = (schema: unknown): ZodTypeAny => schema as ZodTypeAny

describe('reviveDates', () => {
  it('turns ISO strings into Dates where the schema expects z.date()', () => {
    const schema = z.object({ at: z.date(), name: z.string() })
    const result = reviveDates(schema, { at: ISO, name: ISO }) as { at: Date, name: string }
    expect(result.at).toBeInstanceOf(Date)
    expect(result.at.toISOString()).toBe(ISO)
    expect(result.name).toBe(ISO)
  })

  it('follows arrays, tuples, records, optional, nullable, default and refine', () => {
    const schema = z.object({
      list: z.array(z.date()),
      pair: z.tuple([z.string(), z.date()]),
      byKey: z.record(z.date()),
      maybe: z.date().optional(),
      empty: z.date().nullable(),
      withDefault: z.date().default(new Date(0)),
      refined: z.date().refine(() => true),
    })
    const parsed = schema.parse(reviveDates(schema, {
      list: [ISO], pair: ['a', ISO], byKey: { k: ISO }, maybe: ISO, empty: null, withDefault: ISO, refined: ISO,
    }))
    expect(parsed.list[0]).toBeInstanceOf(Date)
    expect(parsed.pair[1]).toBeInstanceOf(Date)
    expect(parsed.byKey.k).toBeInstanceOf(Date)
    expect(parsed.maybe).toBeInstanceOf(Date)
    expect(parsed.empty).toBeNull()
    expect(parsed.withDefault.toISOString()).toBe(ISO)
    expect(parsed.refined).toBeInstanceOf(Date)
  })

  it('keeps the first matching union option, like zod', () => {
    expect(reviveDates(z.union([z.string(), z.date()]), ISO)).toBe(ISO)
    expect(reviveDates(z.union([z.date(), z.string()]), ISO)).toBeInstanceOf(Date)
  })

  it('handles discriminated unions and recursive schemas', () => {
    const Event = z.discriminatedUnion('type', [
      z.object({ type: z.literal('a'), at: z.date() }),
      z.object({ type: z.literal('b'), count: z.number() }),
    ])
    expect((reviveDates(Event, { type: 'a', at: ISO }) as { at: unknown }).at).toBeInstanceOf(Date)

    interface Node { at: Date, children: Node[] }
    const NodeSchema: z.ZodType<Node> = z.lazy(() => z.object({ at: z.date(), children: z.array(NodeSchema) }))
    const tree = reviveDates(NodeSchema, { at: ISO, children: [{ at: ISO, children: [] }] }) as Node
    expect(tree.children[0]!.at).toBeInstanceOf(Date)
  })

  it('leaves strings that are not dates alone, so validation reports them', () => {
    expect(reviveDates(z.object({ at: z.date() }), { at: 'tomorrow-ish' })).toEqual({ at: 'tomorrow-ish' })
  })

  it('does not modify the input value', () => {
    const input = { at: ISO }
    reviveDates(z.object({ at: z.date() }), input)
    expect(input.at).toBe(ISO)
  })

  it('supports zod v4 schemas', () => {
    const schema = z4.object({ at: z4.date(), list: z4.array(z4.date()).optional() })
    const parsed = schema.parse(reviveDates(v4(schema), { at: ISO, list: [ISO] }))
    expect(parsed.at).toBeInstanceOf(Date)
    expect(parsed.list![0]).toBeInstanceOf(Date)
  })
})

describe('runWithRetry with z.date()', () => {
  it('accepts the ISO string the prompt asks for', async () => {
    const adapter = { complete: async () => `{"at":"${ISO}"}` }
    const result = await runWithRetry({ adapter, schema: z.object({ at: z.date() }), prompt: 'p', retries: 1 })
    expect(result.at).toBeInstanceOf(Date)
    expect(result.at.toISOString()).toBe(ISO)
  })
})
