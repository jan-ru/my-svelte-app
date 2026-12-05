import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	EVENTS,
	EVENT_NAME,
	MAX_VALUE_LENGTH,
	REDACTED,
	configureEvents,
	errorType,
	eventRecord,
	failureFields,
	isSensitive,
	logEvent,
	redact,
	requestIdOf,
	resetEvents,
	stackFrames,
	type Level
} from './events';
import { SourceError } from './source-error';

const NOW = new Date('2026-12-04T10:00:00.000Z');

/** Collect what the sink writes, parsed. */
function capture(context: () => Record<string, string> = () => ({})) {
	const lines: { level: Level; record: Record<string, unknown> }[] = [];
	configureEvents({
		write: (level, line) => lines.push({ level, record: JSON.parse(line) as Record<string, unknown> }),
		context,
		now: () => NOW
	});
	return lines;
}

afterEach(() => {
	resetEvents();
	vi.restoreAllMocks();
});

describe('EVENTS', () => {
	it.each(Object.keys(EVENTS))('%s is a flat snake_case name', (name) => {
		expect(name).toMatch(EVENT_NAME);
	});
	it('refuses dotted, prose and module-prefixed names', () => {
		for (const name of ['theme_store.init', 'Login failed', 'source-call', 'source__call', '_x', 'x_']) {
			expect(name).not.toMatch(EVENT_NAME);
		}
	});
});

describe('isSensitive and redact', () => {
	it('matches a term, or the term with a _ before or after it, in any case', () => {
		for (const key of ['key', 'api_key', 'cache_key', 'KEY_hash', 'symbol', 'ticker', 'url', 'email', 'Cookie']) {
			expect(isSensitive(key)).toBe(true);
		}
		for (const key of ['source', 'outcome', 'keyboard', 'monkey', 'urls_seen', 'user_hash']) {
			expect(isSensitive(key)).toBe(false);
		}
	});
	it('blanks sensitive values, leaves out undefined and cuts long strings', () => {
		const long = 'x'.repeat(MAX_VALUE_LENGTH + 50);
		expect(
			redact({ symbol: 'AAPL', api_key: 'TOPSECRET', source: 'fmp', gone: undefined, n: 3, ok: true, none: null, long })
		).toEqual({
			symbol: REDACTED,
			api_key: REDACTED,
			source: 'fmp',
			n: 3,
			ok: true,
			none: null,
			long: `${'x'.repeat(MAX_VALUE_LENGTH)}…`
		});
	});
});

describe('eventRecord', () => {
	it('puts the context and fields in, and time, level and event last so no field can overwrite them', () => {
		const record = eventRecord(
			'warn',
			'source_call',
			{ event: 'forged', level: 'info', outcome: 'limit' },
			{ request_id: 'r1' },
			NOW
		);
		expect(record).toEqual({
			request_id: 'r1',
			outcome: 'limit',
			time: '2026-12-04T10:00:00.000Z',
			level: 'warn',
			event: 'source_call'
		});
	});
	it('replaces a name that is not snake_case', () => {
		expect(eventRecord('info', 'Something happened', {}, {}, NOW).event).toBe('invalid_event_name');
	});
	it('redacts the context as well', () => {
		expect(eventRecord('info', 'login', {}, { url: 'https://x.test/?apikey=K' }, NOW)).toMatchObject({ url: REDACTED });
	});
});

describe('failureFields (#240)', () => {
	it('gives a SourceError’s kind and detail, and anything else’s class name, never a message', () => {
		expect(failureFields(new SourceError('unavailable', 'NYU returned 503', 'status 503'))).toEqual({
			outcome: 'unavailable',
			detail: 'status 503',
			error_type: undefined
		});
		expect(failureFields(new TypeError('fetch failed https://pages.stern.nyu.edu/x.xls'))).toEqual({
			outcome: 'error',
			detail: undefined,
			error_type: 'TypeError'
		});
	});
});

describe('errorType and stackFrames', () => {
	it('gives the class name of an error, never its message', () => {
		expect(errorType(new TypeError('apikey=TOPSECRET'))).toBe('TypeError');
		expect(errorType('text')).toBe('string');
		expect(errorType(null)).toBe('null');
	});
	it('keeps the frames of a stack and drops the first line with the message', () => {
		const error = new Error('https://x.test/?apikey=TOPSECRET');
		error.stack = 'Error: https://x.test/?apikey=TOPSECRET\n    at load (a.ts:1:1)\n    at run (b.ts:2:2)';
		expect(stackFrames(error)).toBe('at load (a.ts:1:1) | at run (b.ts:2:2)');
		const bare = new Error('x');
		bare.stack = 'Error: x';
		expect(stackFrames(bare)).toBeUndefined();
		expect(stackFrames('x')).toBeUndefined();
	});
});

describe('requestIdOf', () => {
	const headers = (id?: string) => new Headers(id === undefined ? {} : { 'x-vercel-id': id });
	it("takes Vercel's x-vercel-id when it is well-formed", () => {
		expect(requestIdOf(headers('fra1::iad1::abc12-1733300000000-0123456789ab'), () => 'new')).toBe(
			'fra1::iad1::abc12-1733300000000-0123456789ab'
		);
	});
	it('makes a new one when it is missing, too long or holds odd characters', () => {
		for (const id of [undefined, 'x'.repeat(129), 'a b', 'a\u001b[31m', '']) {
			expect(requestIdOf(headers(id), () => 'new')).toBe('new');
		}
		expect(requestIdOf(headers())).toMatch(/^[0-9a-f-]{36}$/);
	});
});

describe('logEvent', () => {
	it('writes one JSON line at the level, with the context of the request', () => {
		const lines = capture(() => ({ request_id: 'r1', route: '/financials' }));
		logEvent('error', 'source_failed', { source: 'fmp', part: 'ratios', outcome: 'plan', symbol: 'AAPL' });
		expect(lines).toEqual([
			{
				level: 'error',
				record: {
					request_id: 'r1',
					route: '/financials',
					source: 'fmp',
					part: 'ratios',
					outcome: 'plan',
					symbol: REDACTED,
					time: '2026-12-04T10:00:00.000Z',
					level: 'error',
					event: 'source_failed'
				}
			}
		]);
	});
	it('logs without context outside a request, where the context throws', () => {
		const lines = capture(() => {
			throw new Error('no request');
		});
		logEvent('info', 'login', { outcome: 'allowed' });
		expect(lines[0]?.record).toEqual({ outcome: 'allowed', time: NOW.toISOString(), level: 'info', event: 'login' });
	});
	it('never throws: a sink that fails leaves a log_call_failed line on the console', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		configureEvents({
			write: () => {
				throw new Error('disk full');
			}
		});
		expect(() => {
			logEvent('info', 'cache_lookup', { result: 'hit' });
		}).not.toThrow();
		expect(error).toHaveBeenCalledWith('{"level":"error","event":"log_call_failed","failed_event":"cache_lookup"}');
	});
	it('writes to the console by default', () => {
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		logEvent('info', 'cache_lookup', { source: 'fmp', operation: 'profile', result: 'hit' });
		const line = String(info.mock.calls[0]?.[0]);
		expect(JSON.parse(line)).toMatchObject({ event: 'cache_lookup', source: 'fmp', result: 'hit' });
	});
});

describe('the sink is the only writer', () => {
	const SRC = join(import.meta.dirname, '../..');
	const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
		.map((file) => file.replaceAll('\\', '/'))
		.filter((file) => /\.(ts|svelte)$/.test(file) && !/\.test\.ts$/.test(file) && file !== 'lib/server/events.ts');
	it('finds the source files', () => {
		expect(files).toContain('hooks.server.ts');
		expect(files).toContain('lib/server/cache.ts');
	});
	it('no file but events.ts writes to the console', () => {
		expect(files.filter((file) => /\bconsole\./.test(readFileSync(join(SRC, file), 'utf8')))).toEqual([]);
	});
});
