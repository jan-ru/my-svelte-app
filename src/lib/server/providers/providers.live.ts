import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROVIDERS, type Model, type Source } from '../../source';
import { checkModel, type Outcome } from './contract';
import { scrub } from './fixture';
import { BINDINGS } from './registry';

// Calls the real FMP, Yahoo and Eulerpool with each model's fetcher and checks the result against the model's shape
// (#221). Run with `pnpm run check:sources`; `check-sources.yml` runs it every week with the keys as secrets. A source
// whose key is not set is skipped. Only the source, the model and the outcome are written anywhere: no key, URL,
// upstream text or response.
const SYMBOL = 'AAPL';

type Call = (symbol: string, apiKey: string) => Promise<unknown>;

/** The fetcher of a model with the arguments a statement needs filled in (annual income statement). */
const callOf = (source: Source, model: Model): Call => {
	const fetchers = BINDINGS[source].fetchers as unknown as Readonly<
		Record<string, (...args: unknown[]) => Promise<unknown>>
	>;
	const fetcher = fetchers[model];
	if (fetcher === undefined) throw new Error(`${source} has no ${model} fetcher`);
	return model === 'statement'
		? (symbol, apiKey) => fetcher('income', symbol, apiKey, 'annual')
		: (symbol, apiKey) => fetcher(symbol, apiKey);
};

/** Writes the structure of a live result, without its data, as the fixture of a provider's model (fixture.ts). */
const record = (provider: string, model: Model, value: unknown): void => {
	const dir = fileURLToPath(new URL(`./fixtures/${provider}/`, import.meta.url));
	mkdirSync(dir, { recursive: true });
	writeFileSync(`${dir}${model}.json`, `${JSON.stringify(scrub(value), null, '\t')}\n`);
};

const summary = (lines: readonly string[]): void => {
	const file = process.env.GITHUB_STEP_SUMMARY;
	if (file !== undefined && lines.length > 0) appendFileSync(file, `${lines.join('\n')}\n`);
};

describe('live source contracts', () => {
	// one test with a literal title, so a spec can cite it; each model is checked softly, so a run names every failure
	it('every configured source returns every model in its shape', async () => {
		for (const provider of PROVIDERS) {
			const apiKey = provider.keyName === null ? '' : (process.env[provider.keyName] ?? '');
			if (provider.keyName !== null && apiKey === '') {
				summary([`### ${provider.label}`, `Skipped: ${provider.keyName} is not set`]);
				continue;
			}
			const outcomes: [Model, Outcome][] = [];
			for (const model of provider.models) {
				let value: unknown;
				const outcome = await checkModel(model, async () => (value = await callOf(provider.id, model)(SYMBOL, apiKey)));
				if (outcome === 'ok' && process.env.RECORD_FIXTURES === '1') record(provider.id, model, value);
				outcomes.push([model, outcome]);
			}
			const unavailable = outcomes.filter(([, o]) => o === 'unavailable').map(([m]) => m);
			summary([
				`### ${provider.label}`,
				...outcomes.map(([model, outcome]) => `- ${model}: ${outcome}`),
				...(unavailable.length > 0 ? [`Unavailable, not failed: ${unavailable.join(', ')}`] : [])
			]);
			// the label carries no upstream text, only the source and the model
			for (const [model, outcome] of outcomes) {
				expect
					.soft(
						outcome === 'drift' || outcome === 'credentials' ? outcome : 'ok-or-unavailable',
						`${provider.id} ${model}`
					)
					.toBe('ok-or-unavailable');
			}
		}
	});
});
