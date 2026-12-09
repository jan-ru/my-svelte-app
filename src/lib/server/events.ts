// src/lib/server/events.ts
// Structured log events (#223): one JSON line per event, in the conventions of finance-tools' LOGGING.md. The event
// is a stable, flat snake_case name from EVENTS; detail goes in fields; the outcomes of one operation share one event
// and an `outcome` field. hooks.server.ts configures the sink once (the request id and route of each line); modules
// only call `logEvent`. Nothing else in src writes to the console (events.test.ts).
//
// Privacy is by leaving things out (no ticker, key, URL, upstream text or person), with a safety net: values under a
// sensitive key are blanked whatever a call site passes, and only flat values are accepted, so a raw error or request
// can never be dumped into a line.

import { SourceError, failureDetail, failureKind } from './source-error';

/** Every event this app logs, and what it records. The name is the key: stable, so saved searches keep working. */
export const EVENTS = {
	source_call:
		'One call to a data source (FMP, Yahoo, Eulerpool, NYU): source, operation, outcome, duration_ms; error_type for an outcome of error.',
	cache_lookup: 'One lookup in a source cache: source, operation, result (hit, miss, joined, failed_recently).',
	cache_stale_served: 'A refresh failed and the cached copy was served instead: source, operation, outcome.',
	source_failed:
		'A view part that a source failed to deliver, shown to the visitor as a message: source, part, outcome, detail.',
	nyu_load_failed:
		'The NYU (Damodaran) data could not be loaded: part, outcome, detail for a source failure, error_type otherwise.',
	login:
		'A sign-in finished: outcome (allowed, refused, failed); reason when failed, user_hash when allowed or refused.',
	client_opened:
		'A client PDF or KvK extract was opened on the Client page: saved (whether it held readable valuation data). Never a name, number or file name.',
	unexpected_error:
		'An error SvelteKit did not expect: error_id, method, error_type, stack (frames only, left out when there are none).'
} as const satisfies Readonly<Record<string, string>>;

export type EventName = keyof typeof EVENTS;
export type Level = 'info' | 'warn' | 'error';
export type FieldValue = string | number | boolean | null;
/** An event's fields. Flat values only; an undefined field is left out. */
export type Fields = Readonly<Record<string, FieldValue | undefined>>;

/** The shape of an event name: flat snake_case, no dots (finance-tools' LOGGING.md). */
export const EVENT_NAME = /^[a-z]+(_[a-z]+)*$/;

/**
 * Field names whose values never reach a log line. Matched case-insensitively: the term itself, or the term with a
 * `_` before or after it (`api_key`, `cache_key`, `key_hash`). finance-tools' deny-list, plus what is private here: a
 * ticker or symbol (what someone looks up), an address, a URL (it can carry a key) and a cookie.
 */
export const SENSITIVE_KEYS = [
	'password',
	'secret',
	'token',
	'key',
	'apikey',
	'authorization',
	'auth',
	'bearer',
	'cookie',
	'email',
	'url',
	'symbol',
	'ticker'
] as const;

export const REDACTED = '***REDACTED***';

/** Longest string value kept; the rest is cut, so no field can carry a whole upstream response. */
export const MAX_VALUE_LENGTH = 1000;

export function isSensitive(key: string): boolean {
	const k = key.toLowerCase();
	return SENSITIVE_KEYS.some((t) => k === t || k.startsWith(`${t}_`) || k.endsWith(`_${t}`));
}

const clean = (key: string, value: FieldValue): FieldValue => {
	if (isSensitive(key)) return REDACTED;
	return typeof value === 'string' && value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value;
};

/** The fields as logged: undefined left out, sensitive values blanked, long strings cut. */
export function redact(fields: Fields): Readonly<Record<string, FieldValue>> {
	return Object.fromEntries(
		Object.entries(fields).flatMap(([key, value]) => (value === undefined ? [] : [[key, clean(key, value)]]))
	);
}

/** One log line's record. The time, level and event come first and cannot be overwritten by a field. Pure. */
export function eventRecord(
	level: Level,
	event: string,
	fields: Fields,
	context: Fields,
	now: Date
): Readonly<Record<string, FieldValue>> {
	return {
		...redact(context),
		...redact(fields),
		time: now.toISOString(),
		level,
		event: EVENT_NAME.test(event) ? event : 'invalid_event_name'
	};
}

/** The class name of a thrown value, the one part of an unknown error that is safe to log. */
export const errorType = (error: unknown): string =>
	error instanceof Error ? error.name : error === null ? 'null' : typeof error;

/**
 * The fields of a failure: a `SourceError`'s kind and detail (a class name or status), or `error` with the class name
 * of anything else. Never a message.
 */
export const failureFields = (error: unknown): Fields => ({
	outcome: failureKind(error),
	detail: failureDetail(error),
	error_type: error instanceof SourceError ? undefined : errorType(error)
});

/** An error's stack without its first line, which holds the message (and so possibly upstream text). */
export const stackFrames = (error: unknown): string | undefined =>
	error instanceof Error && error.stack
		? error.stack
				.split('\n')
				.slice(1)
				.map((line) => line.trim())
				.join(' | ') || undefined
		: undefined;

/** The shape of a request id taken from a header: bounded and printable, as finance-tools' RequestIdMiddleware takes it. */
export const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * The id of a request: Vercel's `x-vercel-id`, so our lines match Vercel's own request log, or a new one when it is
 * missing or not well-formed (it lands in every line, so an odd value is replaced rather than logged).
 */
export function requestIdOf(headers: Headers, newId: () => string = () => crypto.randomUUID()): string {
	const id = headers.get('x-vercel-id');
	return id !== null && REQUEST_ID.test(id) ? id : newId();
}

/** Where lines go and what every line carries. */
export interface Sink {
	readonly write: (level: Level, line: string) => void;
	/** Fields every line carries, such as the request id; read per line. May throw outside a request. */
	readonly context: () => Fields;
	readonly now: () => Date;
}

const DEFAULT_SINK: Sink = {
	write: (level, line) => {
		console[level](line);
	},
	context: () => ({}),
	now: () => new Date()
};

let sink: Sink = DEFAULT_SINK;

/** Set up the sink: done once, by the application (hooks.server.ts). Parts left out keep their current value. */
export function configureEvents(options: Partial<Sink>): void {
	sink = { ...sink, ...options };
}

/** Back to the default sink: the console, no context. For tests. */
export function resetEvents(): void {
	sink = DEFAULT_SINK;
}

const contextOf = (): Fields => {
	try {
		return sink.context();
	} catch {
		return {};
	}
};

/** Log one event. Never throws: a failure to log must not change the answer of the code that logs. */
export function logEvent(level: Level, event: EventName, fields: Fields = {}): void {
	try {
		sink.write(level, JSON.stringify(eventRecord(level, event, fields, contextOf(), sink.now())));
	} catch {
		try {
			console.error(JSON.stringify({ level: 'error', event: 'log_call_failed', failed_event: event }));
		} catch {
			// nothing left to report to
		}
	}
}
