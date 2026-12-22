import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROVIDERS } from '../../source';
import { outcomeOfValue } from './contract';
import { scrub } from './fixture';

// Recorded by `RECORD_FIXTURES=1 pnpm run check:sources` (providers.live.ts); see fixture.ts.
// Eulerpool's fixtures need its key: run the recording with EULERPOOL_API_KEY set, then delete this set.
const NOT_RECORDED: ReadonlySet<string> = new Set(['eulerpool']);
const dir = (provider: string): string => fileURLToPath(new URL(`./fixtures/${provider}/`, import.meta.url));
const read = (provider: string, model: string): unknown =>
	JSON.parse(readFileSync(`${dir(provider)}${model}.json`, 'utf8')) as unknown;

describe('the recorded fixtures', () => {
	// literal titles, so a spec can cite them; each fixture is checked softly, so a run names every failure
	it('every recorded model has a fixture in its shape that holds no data', () => {
		for (const provider of PROVIDERS.filter((p) => !NOT_RECORDED.has(p.id))) {
			for (const model of provider.models) {
				const label = `${provider.id} ${model}`;
				expect.soft(existsSync(`${dir(provider.id)}${model}.json`), `${label}: recorded`).toBe(true);
				if (!existsSync(`${dir(provider.id)}${model}.json`)) continue;
				const fixture = read(provider.id, model);
				expect.soft(outcomeOfValue(model, fixture), `${label}: shape`).toBe('ok');
				expect.soft(scrub(fixture), `${label}: scrubbed`).toEqual(fixture);
			}
		}
	});

	it('no fixture is left over for a model its provider no longer serves', () => {
		for (const provider of PROVIDERS) {
			const files = existsSync(dir(provider.id)) ? readdirSync(dir(provider.id)) : [];
			const models = (provider.models as readonly string[]).map((m) => `${m}.json`);
			expect
				.soft(
					files.filter((f) => !models.includes(f)),
					provider.id
				)
				.toEqual([]);
		}
	});
});
