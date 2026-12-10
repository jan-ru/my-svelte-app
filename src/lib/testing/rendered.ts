/**
 * Server-rendered markup without Svelte's hydration comments (`<!--[-->`, `<!--]-->`, `<!---->`), so a test can match
 * the text a reader sees. Removes comments until none is left: one pass of a regex can join the ends of two
 * comments into a new `<!--` (CodeQL js/incomplete-multi-character-sanitization). Test-only; not a sanitizer.
 */
export function withoutComments(html: string): string {
	let previous: string;
	let out = html;
	do {
		previous = out;
		out = out.replace(/<!--[^]*?-->/g, '');
	} while (out !== previous);
	return out;
}
