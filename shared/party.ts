import { z } from 'zod'
import registry from './debuffs.json' with { type: 'json' }

export const debuffs = registry
/** HTTP long-polling protocol. Version 1 was the removed WebSocket transport. */
export const version = 2
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const roomCode = z.string().regex(/^[A-Z2-9]{6}$/)
const uuid = z.uuid()
const name = z.string().trim().min(1).max(32).regex(/^[^\p{C}]+$/u)
const empty = z.strictObject({})
const clock = z.number().int().nonnegative()

const schemas = {
  'party.create': z.strictObject({ name, nickname: name }),
  'party.join': z.strictObject({ code: roomCode, nickname: name }),
  'session.resume': z.strictObject({ token }),
  'party.leave': empty,
  'party.close': empty,
  'party.ready': z.strictObject({ enabled: z.boolean() }),
  'party.rename': z.strictObject({ nickname: name }),
  'party.settings': z.strictObject({
    uniqueHeroes: z.boolean(),
    uniqueRoles: z.boolean(),
    cooldown: z.number().int().min(15).max(600),
  }),
  'party.transfer': z.strictObject({ target: uuid }),
  'party.kick': z.strictObject({ target: uuid }),
  'party.reset': empty,
  'party.confirm': empty,
  'random.start': z.strictObject({
    kind: z.enum(['hero', 'role', 'build', 'all']),
    scope: z.enum(['self', 'party']),
  }),
  'client.code': empty,
  'client.claim': z.strictObject({ code: z.string().regex(/^[A-Z2-9]{10}$/) }),
  'client.confirm': z.strictObject({ request: uuid }),
  'client.unpair': empty,
  'challenge.consent': z.strictObject({ enabled: z.boolean() }),
  'client.arm': z.strictObject({ enabled: z.boolean(), minInterval: z.number().int().min(5).max(600) }),
  'debuff.send': z.strictObject({ target: uuid, effect: z.literal('charge') }),
  'debuff.status': z.strictObject({ event: uuid, status: z.enum(['received', 'completed', 'rejected']) }),
}
export type Command = keyof typeof schemas
export type Params<K extends Command> = z.input<(typeof schemas)[K]>

export const envelope = z.strictObject({
  v: z.literal(version),
  id: uuid,
  type: z.string().max(40),
  room: z.string().max(12),
  member: z.string().max(36),
  at: z.number().int(),
  data: z.record(z.string(), z.unknown()),
})
export type Packet = z.infer<typeof envelope>

/** Commands and polls carry a cursor so an interrupted HTTP response can be retried safely. */
export const commandRequest = z.strictObject({
  client: uuid,
  cursor: clock,
  revision: clock,
  token: token.optional(),
  command: envelope,
})
export const pollRequest = z.strictObject({
  v: z.literal(version),
  client: uuid,
  cursor: clock,
  revision: clock,
  room: z.string().max(12),
  member: z.string().max(36),
  token: token.optional(),
  at: z.number().int(),
})
export type CommandRequest = z.infer<typeof commandRequest>
export type PollRequest = z.infer<typeof pollRequest>

export function parseCommand(input: unknown) {
  const m = envelope.parse(typeof input === 'string' ? JSON.parse(input) : input)
  if (!Object.hasOwn(schemas, m.type) || Math.abs(Date.now() - m.at) > 60_000)
    throw Error('Сообщение устарело или неизвестно.')
  const type = m.type as Command
  return { ...m, type, data: schemas[type].parse(m.data) } as {
    [K in Command]: Omit<typeof m, 'type' | 'data'> & { type: K; data: z.output<(typeof schemas)[K]> }
  }[Command]
}

export function packet(type: string, room: string, member: string, data: object = {}): Packet {
  return {
    v: version,
    id: crypto.randomUUID(),
    at: Date.now(),
    type,
    room,
    member,
    // Rooms keep mutating after an event is queued. Snapshot JSON data so live
    // outboxes and idempotent cached replies cannot change retroactively.
    data: structuredClone(data) as Record<string, unknown>,
  }
}

export function commandPacket<K extends Command>(
  type: K,
  room: string,
  member: string,
  data: Params<K>,
  client: string,
  cursor: number,
  revision: number,
  credential?: string,
): CommandRequest {
  return {
    client,
    cursor,
    revision,
    ...(credential ? { token: credential } : {}),
    command: packet(type, room, member, data as object),
  }
}

export type Kind = 'hero' | 'role' | 'build' | 'all'
const gameId = z.number().int().nonnegative()
const memberState = z.object({
  id: uuid,
  nickname: name,
  ready: z.boolean(),
  web: z.boolean(),
  client: z.boolean(),
  consent: z.boolean(),
  armed: z.boolean(),
  minInterval: z.number().int().min(5).max(600),
  nextSend: clock,
  nextReceive: clock,
  hero: gameId,
  role: z.number().int().min(0).max(5),
  build: z.array(gameId).max(6),
})
const roundState = z.object({
  id: uuid,
  kind: z.enum(['hero', 'role', 'build', 'all']),
  targets: z.array(uuid).max(5),
  start: clock,
  duration: z.number().int().positive().max(10000),
  seed: gameId,
})
const deliveryState = z.object({
  id: uuid,
  effect: z.literal('charge'),
  from: uuid,
  to: uuid,
  sender: name,
  recipient: name,
  at: clock,
  updated: clock,
  receivedAt: clock.optional(),
  status: z.enum(['accepted', 'received', 'completed', 'rejected']),
  reason: z.string().max(128),
})
export const roomState = z.object({
  code: roomCode,
  id: uuid,
  name,
  host: uuid,
  members: z.array(memberState).min(1).max(5),
  uniqueHeroes: z.boolean(),
  uniqueRoles: z.boolean(),
  cooldown: z.number().int().min(15).max(600),
  round: roundState.nullable(),
  reset: z.array(uuid).max(5).nullable(),
  history: z.array(deliveryState).max(100),
  created: clock,
  revision: clock.default(1),
})
export type Member = z.infer<typeof memberState>
export type Round = z.infer<typeof roundState>
export type Delivery = z.infer<typeof deliveryState>
export type Room = z.infer<typeof roomState>
