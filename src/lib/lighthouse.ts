// src/lib/lighthouse.ts
// Lighthouse scores per page, kept across releases so a drop is visible (#224). metrics.json carries the home page's
// scores only (`LIGHTHOUSE_PATH`), in the shape jan-ru/control-tower reads; this is the per-page record beside it:
// `lighthouse.json`, attached to each release, and the comparison of two of them that the release PDF and CI's
// Lighthouse job show. Pure; scripts/lighthouse-report.ts and scripts/build-overview.ts do the I/O. Lighthouse stays
// out of the merge gate: a drop is reported, never enforced.
import { lighthouseScores, urlPath, type LighthouseScores } from './metrics.ts';

export const CATEGORIES = ['performance', 'accessibility', 'best_practices', 'seo'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
	performance: 'Performance',
	accessibility: 'Accessibility',
	best_practices: 'Best practices',
	seo: 'SEO'
};

/**
 * The drop, in points (0 to 100), from which a category counts as a regression. Each page is audited once per run, and
 * performance moves by several points between runs on a shared runner, so only a large drop counts there. The other
 * categories are checks that pass or fail, so any drop is real.
 */
export const REGRESSION_POINTS: Readonly<Record<Category, number>> = {
	performance: 10,
	accessibility: 1,
	best_practices: 1,
	seo: 1
};

/** One audited page and its category scores, 0 to 1 as Lighthouse gives them. */
export interface PageScores extends LighthouseScores {
	readonly path: string;
}

/** `lighthouse.json`: the scores of every audited page at one commit. */
export interface LighthouseReport {
	readonly version: 1;
	readonly commit: string;
	readonly ref: string;
	readonly measured_at: string;
	readonly pages: readonly PageScores[];
}

/** One category of one page: the score in points, and the change against the previous report when it had one. */
export interface ScoreCell {
	readonly points: number | undefined;
	readonly delta: number | undefined;
	readonly regressed: boolean;
}

export interface PageRow {
	readonly path: string;
	readonly cells: Readonly<Record<Category, ScoreCell>>;
}

/** Every page of the current report, compared with the previous one, and one line per regression. */
export interface LighthouseComparison {
	readonly rows: readonly PageRow[];
	readonly regressions: readonly string[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isScore = (value: unknown): boolean =>
	value === undefined || (typeof value === 'number' && value >= 0 && value <= 1);

/** The scores of every page in a run's Lighthouse results, by path. A page Lighthouse scored nothing on is left out. */
export function pagesFromResults(results: readonly unknown[]): readonly PageScores[] {
	const paths = [...new Set(results.flatMap((r) => urlPath(isRecord(r) ? r.requestedUrl : undefined) ?? []))].sort();
	return paths.flatMap((path) => {
		const scores = lighthouseScores(results, path);
		return scores ? [{ path, ...scores }] : [];
	});
}

/** A `lighthouse.json`, checked as far as the comparison reads it. */
export function isLighthouseReport(value: unknown): value is LighthouseReport {
	if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.pages)) return false;
	return value.pages.every(
		(page: unknown) =>
			isRecord(page) && typeof page.path === 'string' && CATEGORIES.every((category) => isScore(page[category]))
	);
}

const points = (score: number | undefined): number | undefined =>
	score === undefined ? undefined : Math.round(score * 100);

const signed = (n: number): string => (n > 0 ? `+${String(n)}` : n < 0 ? `−${String(-n)}` : '±0');

/** Compares the current pages with the previous report's; without one, the rows carry no change and nothing regressed. */
export function compareLighthouse(
	current: readonly PageScores[],
	previous: readonly PageScores[] | undefined
): LighthouseComparison {
	const before = new Map((previous ?? []).map((page) => [page.path, page]));
	const rows = current.map((page): PageRow => {
		const old = before.get(page.path);
		const cell = (category: Category): ScoreCell => {
			const now = points(page[category]);
			const then = points(old?.[category]);
			const delta = now !== undefined && then !== undefined ? now - then : undefined;
			return { points: now, delta, regressed: delta !== undefined && -delta >= REGRESSION_POINTS[category] };
		};
		return {
			path: page.path,
			cells: {
				performance: cell('performance'),
				accessibility: cell('accessibility'),
				best_practices: cell('best_practices'),
				seo: cell('seo')
			}
		};
	});
	const regressions = rows.flatMap((row) =>
		CATEGORIES.flatMap((category) => {
			const { points: now, delta, regressed } = row.cells[category];
			return regressed && now !== undefined && delta !== undefined
				? [`${row.path} ${CATEGORY_LABELS[category]}: ${String(now - delta)} → ${String(now)} (${signed(delta)})`]
				: [];
		})
	);
	return { rows, regressions };
}

/** A cell as text: the score in points, and the change when there is one. */
export function cellText(cell: ScoreCell): string {
	if (cell.points === undefined) return '–';
	return cell.delta === undefined || cell.delta === 0
		? String(cell.points)
		: `${String(cell.points)} (${signed(cell.delta)})`;
}

/** The comparison as a Markdown table for a job summary; `against` names what it was compared with. */
export function comparisonMarkdown(comparison: LighthouseComparison, against: string | undefined): string {
	const head = `| Page | ${CATEGORIES.map((c) => CATEGORY_LABELS[c]).join(' | ')} |`;
	const rule = `| --- | ${CATEGORIES.map(() => '---:').join(' | ')} |`;
	const body = comparison.rows.map(
		(row) =>
			`| \`${row.path}\` | ${CATEGORIES.map((c) => {
				const text = cellText(row.cells[c]);
				return row.cells[c].regressed ? `**${text}**` : text;
			}).join(' | ')} |`
	);
	const basis = against
		? `Compared with release ${against}. A drop of ${String(REGRESSION_POINTS.performance)} points or more in performance (one run per page, so it moves between runs), or any drop in the other categories, is marked in bold.`
		: 'No earlier release has a lighthouse.json, so there is nothing to compare with yet.';
	const found =
		comparison.regressions.length === 0
			? 'No regressions.'
			: `Regressions:\n\n${comparison.regressions.map((r) => `- ${r}`).join('\n')}`;
	return ['## Lighthouse by page', '', head, rule, ...body, '', basis, '', found, ''].join('\n');
}
