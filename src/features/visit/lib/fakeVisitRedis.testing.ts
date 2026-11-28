/** 테스트 전용 — 가짜 Redis(ioredis 의 `Redis` 자리). 방문 경로가 보낸 명령을 받은 그대로 적고,
 * `SET`(NX · GET · EX · PX) · `GET` · `XADD` 를 Redis 처럼 답한다. `EXAT` · `PXAT` 는 Redis 6.2 미만처럼 문법 오류로 거절한다
 * (서버의 Redis 판을 모른다 — 명세 §13).
 * 상태는 globalThis 에 둔다 — `vi.resetModules()` 로 경로 모듈을 두 번 올려도(front 두 자리 · 다시 뜸) 같은 Redis 를 본다.
 * 쓰는 법: 테스트 파일에서 `vi.mock("ioredis", async () => { const fake = await import("…/fakeVisitRedis.testing"); return { default: fake.FakeRedis, Redis: fake.FakeRedis }; })` */
import { EventEmitter } from "node:events";

export type FakeRedisArgument = string | number | Buffer;
export interface FakeRedisCommand { name: "set" | "get" | "xadd"; args: string[] }
/** 명령 하나의 답을 바꾼다 — 던지면 동기로 던지고, Promise 를 돌려주면 그 Promise 가 답이다 */
export type FakeRedisOverride = (args: string[]) => unknown;

interface StoredString { value: string; expiresAtMs: number | null }
interface FakeRedisState {
  instances: FakeRedis[];
  commands: FakeRedisCommand[];
  strings: Map<string, StoredString>;
  overrides: Partial<Record<FakeRedisCommand["name"], FakeRedisOverride>>;
  sequence: number;
}

const STATE_KEY = "__fakeVisitRedisState";
const globalHolder = globalThis as unknown as Record<string, FakeRedisState | undefined>;

export function fakeRedisState(): FakeRedisState {
  globalHolder[STATE_KEY] ??= { instances: [], commands: [], strings: new Map(), overrides: {}, sequence: 0 };
  return globalHolder[STATE_KEY]!;
}

export function resetFakeRedis(): void {
  globalHolder[STATE_KEY] = { instances: [], commands: [], strings: new Map(), overrides: {}, sequence: 0 };
}

/** 지금 살아 있는(만료되지 않은) 글자 열쇠 — 만료 시각은 `Date.now()`(테스트가 바꾼 시계)로 판정 */
export function liveString(key: string): StoredString | null {
  const stored = fakeRedisState().strings.get(key);
  if (!stored) return null;
  if (stored.expiresAtMs !== null && stored.expiresAtMs <= Date.now()) return null;
  return stored;
}

/** Redis 의 SET 그대로 — NX · XX · GET · EX · PX · KEEPTTL. EXAT · PXAT 는 받지 않는다(6.2 미만의 Redis 처럼 `ERR syntax error`) */
export function defaultSet(args: string[]): string | null {
  const [key, value, ...options] = args;
  let onlyIfAbsent = false;
  let onlyIfPresent = false;
  let returnOld = false;
  let expiresAtMs: number | null = null;
  for (let index = 0; index < options.length; index += 1) {
    const option = options[index].toUpperCase();
    const amount = () => Number(options[++index]);
    if (option === "NX") onlyIfAbsent = true;
    else if (option === "XX") onlyIfPresent = true;
    else if (option === "GET") returnOld = true;
    else if (option === "EX") expiresAtMs = Date.now() + amount() * 1000;
    else if (option === "PX") expiresAtMs = Date.now() + amount();
    else if (option === "KEEPTTL") expiresAtMs = liveString(key)?.expiresAtMs ?? null;
    else throw new Error("ERR syntax error");
  }
  const old = liveString(key);
  const skip = (onlyIfAbsent && old !== null) || (onlyIfPresent && old === null);
  if (!skip) fakeRedisState().strings.set(key, { value, expiresAtMs });
  if (returnOld) return old?.value ?? null;
  return skip ? null : "OK";
}

export function defaultGet(args: string[]): string | null {
  return liveString(args[0])?.value ?? null;
}

export function defaultXadd(): string {
  const state = fakeRedisState();
  state.sequence += 1;
  return `${Date.now()}-${state.sequence}`;
}

function answer(name: FakeRedisCommand["name"], rawArgs: FakeRedisArgument[], fallback: (args: string[]) => unknown): Promise<unknown> {
  const args = rawArgs.map((argument) => String(argument));
  const state = fakeRedisState();
  state.commands.push({ name, args });
  const override = state.overrides[name];
  if (override) {
    const result = override(args);            // 동기로 던지면 그대로 던진다
    return result instanceof Promise ? result : Promise.resolve(result);
  }
  try {
    return Promise.resolve(fallback(args));
  } catch (error) {
    return Promise.reject(error);
  }
}

/** ioredis `Redis` 의 자리 — `new Redis(url, options)` 로 만든다고 본다 */
export class FakeRedis extends EventEmitter {
  readonly url: unknown;
  readonly options: Record<string, unknown>;

  constructor(url?: unknown, options?: Record<string, unknown>) {
    super();
    this.url = url;
    this.options = options ?? {};
    fakeRedisState().instances.push(this);
  }

  set(...args: FakeRedisArgument[]): Promise<unknown> { return answer("set", args, defaultSet); }
  get(...args: FakeRedisArgument[]): Promise<unknown> { return answer("get", args, defaultGet); }
  xadd(...args: FakeRedisArgument[]): Promise<unknown> { return answer("xadd", args, defaultXadd); }
  quit(): Promise<string> { return Promise.resolve("OK"); }
  disconnect(): void { /* 끊을 것이 없다 */ }
}

/** XADD 한 번을 읽은 꼴 — `XADD <stream> MAXLEN ~ <n> * <칸 값 …>` 이 아니면 `shape` 에 받은 그대로 */
export interface RecordedXadd {
  stream: string;
  /** 스트림 이름 뒤 `*` 앞까지(예: `["MAXLEN", "~", "50000"]`) */
  trimArgs: string[];
  /** `*`(Redis 가 ID 를 발번) 자리의 글자 */
  id: string;
  fields: Record<string, string>;
  /** 같은 칸이 두 번 왔으면 그 이름들 */
  duplicateFields: string[];
  args: string[];
}

export function recordedXadds(): RecordedXadd[] {
  return fakeRedisState().commands.filter((command) => command.name === "xadd").map(({ args }) => {
    const [stream, ...rest] = args;
    const idIndex = rest.indexOf("*");
    const trimArgs = idIndex < 0 ? rest : rest.slice(0, idIndex);
    const pairs = idIndex < 0 ? [] : rest.slice(idIndex + 1);
    const fields: Record<string, string> = {};
    const duplicateFields: string[] = [];
    for (let index = 0; index + 1 < pairs.length; index += 2) {
      if (pairs[index] in fields) duplicateFields.push(pairs[index]);
      fields[pairs[index]] = pairs[index + 1];
    }
    if (pairs.length % 2 === 1) duplicateFields.push("(값 없는 칸)");
    return { stream, trimArgs, id: idIndex < 0 ? "" : "*", fields, duplicateFields, args };
  });
}
