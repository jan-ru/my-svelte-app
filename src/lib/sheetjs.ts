// SheetJS (`xlsx`) comes from cdn.sheetjs.com, which Dependabot cannot watch (#222). The scheduled check
// (`scripts/check-sheetjs.ts`, `check-sheetjs.yml`) compares the installed version with the newest tag on SheetJS's own
// git server and asks GitHub's advisory database about the installed version. This module holds the pure part: data in,
// a report out. Node runs the script directly, so this file imports nothing.

type Version = readonly [number, number, number];

/** An advisory that affects the installed version, as much of it as the report shows. */
export interface Advisory {
	readonly id: string;
	readonly severity: string;
	readonly url: string;
}

export interface SheetjsReport {
	/** Something to act on: a newer release or an advisory. */
	readonly needed: boolean;
	/** One line for the run log. */
	readonly summary: string;
	/** Markdown for the issue, when `needed`. */
	readonly body: string;
}

/** The title of the issue the workflow opens, and finds again to comment on instead of opening another. */
export const ISSUE_TITLE = 'SheetJS: a new release or an advisory to review';

const parse = (text: string): Version | undefined => {
	const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
	return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
};

const compare = (a: Version, b: Version): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The version in the `xlsx` dependency of package.json, a CDN tarball URL such as `.../xlsx-0.20.3/xlsx-0.20.3.tgz`. */
export const installedVersion = (dependency: string): string | undefined => {
	const match = /\/xlsx-(\d+\.\d+\.\d+)\.tgz$/.exec(dependency);
	return match?.[1];
};

/** The newest release among the tags git.sheetjs.com returns; tags that are not `vX.Y.Z` (pre-releases) are skipped. */
export const newestTag = (tags: unknown): string | undefined => {
	if (!Array.isArray(tags)) return undefined;
	const versions = tags.flatMap((tag: unknown) => {
		const version = isRecord(tag) && typeof tag.name === 'string' ? parse(tag.name) : undefined;
		return version ? [version] : [];
	});
	const newest = versions.reduce<Version | undefined>(
		(best, version) => (best === undefined || compare(version, best) > 0 ? version : best),
		undefined
	);
	return newest?.join('.');
};

/** The advisories in a GitHub `/advisories` response; undefined when it is not a list, so a changed API fails loudly. */
export const advisories = (data: unknown): readonly Advisory[] | undefined => {
	if (!Array.isArray(data)) return undefined;
	return data.flatMap((item: unknown) =>
		isRecord(item) && typeof item.ghsa_id === 'string' && typeof item.html_url === 'string'
			? [
					{
						id: item.ghsa_id,
						severity: typeof item.severity === 'string' ? item.severity : 'unknown',
						url: item.html_url
					}
				]
			: []
	);
};

const UPGRADE_STEPS = [
	'## Upgrade steps',
	'',
	'1. Read the release notes on <https://git.sheetjs.com/sheetjs/sheetjs/tags> and the advisories above.',
	'2. On a branch: `npm install https://cdn.sheetjs.com/xlsx-<version>/xlsx-<version>.tgz`. The lockfile records the new `integrity` hash; check it changed only for `xlsx`.',
	'3. `npm test` (`valuation-template.test.ts` writes and reads workbooks) and `npm run check:data` (reads the real NYU workbooks through `nyu.ts`).',
	'4. Open a PR; close this issue with it.',
	'',
	'Background: `docs/quality/README.md`, *What to watch*.'
].join('\n');

/** What the check found, and the issue text when there is something to do. */
export const sheetjsReport = (installed: string, newest: string, found: readonly Advisory[]): SheetjsReport => {
	const have = parse(installed);
	const latest = parse(newest);
	const newer = have !== undefined && latest !== undefined && compare(latest, have) > 0;
	const lines = [
		`Installed: **${installed}** (from \`cdn.sheetjs.com\`). Newest release on git.sheetjs.com: **${newest}**.`,
		'',
		newer ? `- A newer release is out: ${installed} → ${newest}.` : '- The installed version is the newest release.',
		found.length === 0
			? `- GitHub's advisory database lists no advisory for xlsx ${installed}.`
			: `- ${String(found.length)} ${found.length === 1 ? 'advisory affects' : 'advisories affect'} xlsx ${installed}:`,
		...found.map((advisory) => `  - [${advisory.id}](${advisory.url}) (${advisory.severity})`)
	];
	const needed = newer || found.length > 0;
	const summary = needed
		? `xlsx ${installed}: ${newer ? `newer release ${newest}` : 'newest'}, ${String(found.length)} advisories`
		: `xlsx ${installed} is the newest release and has no advisories`;
	return { needed, summary, body: needed ? `${lines.join('\n')}\n\n${UPGRADE_STEPS}\n` : `${lines.join('\n')}\n` };
};
