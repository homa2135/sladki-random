import { z } from 'zod'
import registry from './debuffs.json' with { type: 'json' }
export const debuffs = registry
export const version = 1
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const roomCode = z.string().regex(/^[A-Z2-9]{6}$/)
const uuid = z.uuid()
const name = z.string().trim().min(1).max(32).regex(/^[^\p{C}]+$/u)
const empty = z.strictObject({})
const schemas = {
  'party.create': z.strictObject({ name, nickname: name }),
  'party.join': z.strictObject({ code: roomCode, nickname: name }),
  'session.resume': z.strictObject({ token }),
  'party.leave': empty, 'party.close': empty,
  'party.ready': z.strictObject({ enabled: z.boolean() }),
  'party.rename': z.strictObject({ nickname: name }),
  'party.settings': z.strictObject({ uniqueHeroes: z.boolean(), uniqueRoles: z.boolean(), cooldown: z.number().int().min(15).max(600) }),
  'party.transfer': z.strictObject({ target: uuid }), 'party.kick': z.strictObject({ target: uuid }),
  'party.reset': empty, 'party.confirm': empty,
  'random.start': z.strictObject({ kind: z.enum(['hero','role','build','all']), scope: z.enum(['self','party']) }),
  'client.code': empty, 'client.claim': z.strictObject({ code: z.string().regex(/^[A-Z2-9]{10}$/) }),
  'client.confirm': z.strictObject({ request: uuid }), 'client.unpair': empty,
  'challenge.consent': z.strictObject({ enabled: z.boolean() }),
  'client.arm': z.strictObject({ enabled: z.boolean(), minInterval: z.number().int().min(5).max(600) }),
  'debuff.send': z.strictObject({ target: uuid, effect: z.literal('charge') }),
  'debuff.status': z.strictObject({ event: uuid, status: z.enum(['received','completed','rejected']) })
}
export type Command = keyof typeof schemas
export type Params<K extends Command> = z.input<(typeof schemas)[K]>
export const envelope = z.strictObject({ v: z.literal(1), id: uuid, type: z.string().max(40),
  room: z.string().max(12), member: z.string().max(36), at: z.number().int(), data: z.record(z.string(), z.unknown()) })
export function parseCommand(raw: string) {
  const m = envelope.parse(JSON.parse(raw))
  if (!Object.hasOwn(schemas, m.type) || Math.abs(Date.now() - m.at) > 60_000) throw Error('Сообщение устарело или неизвестно.')
  const type = m.type as Command
  return { ...m, type, data: schemas[type].parse(m.data) } as {
    [K in Command]: Omit<typeof m, 'type'|'data'> & {type: K; data: z.output<(typeof schemas)[K]>}
  }[Command]
}
export function packet(type: string, room: string, member: string, data: object = {}) {
  return { v: version, id: crypto.randomUUID(), at: Date.now(), type, room, member, data }
}
export type Kind = 'hero'|'role'|'build'|'all'
export type Member = { id: string; nickname: string; ready: boolean; web: boolean; client: boolean;
  consent: boolean; armed: boolean; minInterval: number; nextSend: number; nextReceive: number;
  hero: number; role: number; build: number[] }
export type Round = {id: string; kind: Kind; targets: string[]; start: number; duration: number; seed: number}
export type Delivery = {id: string; effect: 'charge'; from: string; to: string; sender: string; recipient: string;
  at: number; updated: number; status: 'accepted'|'received'|'completed'|'rejected'; reason: string}
export type Room = {code: string; id: string; name: string; host: string; members: Member[];
  uniqueHeroes: boolean; uniqueRoles: boolean; cooldown: number; round: Round|null; reset: string[]|null;
  history: Delivery[]; created: number }
