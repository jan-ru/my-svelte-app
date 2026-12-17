# Biome formatter: implementation plan (#275)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Biome 2.6.11 replaces Prettier as my-svelte-app's formatter. The pages and CI's format step stay as they are.

**Architecture:**
- One root `biome.json` carries `.prettierrc`'s style and `.prettierignore`'s exclusions. Biome's experimental full Svelte support is on, and its linter and assists are off.
- The `format` scripts call Biome, and CI's existing `pnpm run format:check` step runs it unchanged.
- The one-time reformat is its own commit.

**Tech Stack:** Biome 2.6.11, pnpm 10.28.0 (from `packageManager`), Node 24, Vitest, Svelte 5 / SvelteKit 3.

**Spec:** `docs/designs/275-biome-formatter.md` (approved), with ADR-019 (`docs/adr/0019-biome-formats-the-repository.md`, Proposed).

## Global Constraints

- **Node and pnpm:** Node 24 only: `export PATH=/opt/homebrew/opt/node@24/bin:$PATH` in every shell. Run pnpm as `npx -y pnpm@10.28.0 …`, the version `packageManager` pins; never use the machine's default Node (26) or pnpm.
- **Biome:** `@biomejs/biome` is pinned exactly at `2.6.11`, in `devDependencies`.
- **Formatter style:**
  - tabs, `lineWidth` 120;
  - JS: single quotes, `trailingCommas: none`;
  - CSS: single quotes;
  - HTML: `experimentalFullSupportEnabled: true`, formatter enabled, `indentScriptAndStyle: true`, `selfCloseVoidElements: "always"`.
- **Excluded files:** `package.json`, `pnpm-lock.yaml`, `src/lib/data/**`, `design/**`, `src/lib/styles/generated/**`, `docs/api/**`, `static/**`, `**/*.md`. Biome reads `.gitignore` too (`vcs.useIgnoreFile`). A folder is always written `dir/**`.
- **Linter:** Biome's `linter` and `assist` are off. ESLint is unchanged, and `eslint-config-prettier` / `svelte.configs.prettier` stay.
- **Removed:** `prettier`, `prettier-plugin-svelte`, `.prettierrc`, `.prettierignore`.
- **Commits:**
  - The trailer is exactly `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Don't push and don't switch branches.
  - Work on branch `issue-275-biome`.
- **TypeScript only** (`AGENTS.md`): add no `.js`, `.mjs` or `.cjs` file to the repository.
- **Every tracked file belongs to a feature** in `features.toml`. The check is `python3.14 ../control-tower/scripts/features.py --root .`.

---

### Task 1: Biome is the formatter, test first, with the one-time reformat

**Files:**
- Create: `biome.json`
- Modify: `package.json` (scripts, devDependencies), `pnpm-lock.yaml`, `src/lib/tooling-config.test.ts:7,81-93`, `src/routes/shell.test.ts:82`, `features.toml:172`
- Delete: `.prettierrc`, `.prettierignore`
- Reformatted by Biome: 44 `.svelte` files, 7 `.ts` files and `src/app.html` (the spike's count; the real count may differ slightly)

**Interfaces:**
- Produces, for Task 2:
  - the test title `hold every file to Biome except what biome.json leaves out`, in the `describe('the static checks')` block;
  - the scripts `format` = `biome format --write .` and `format:check` = `biome format .`.

- [ ] **Step 1: Write the failing test.** In `src/lib/tooling-config.test.ts`:
  - delete the line `import { getFileInfo } from 'prettier';`;
  - replace the whole `it('hold every file to Prettier except what .prettierignore names', …)` block (lines 81-93) with:

```ts
	it('hold every file to Biome except what biome.json leaves out', () => {
		expect(pkg.scripts['format:check']).toBe('biome format .');
		expect(pkg.scripts.format).toBe('biome format --write .');
		const biome = JSON.parse(read('biome.json')) as {
			files: { includes: string[] };
			linter: { enabled: boolean };
			assist: { enabled: boolean };
			html: { experimentalFullSupportEnabled: boolean; formatter: { enabled: boolean } };
		};
		expect(biome.linter.enabled).toBe(false);
		expect(biome.assist.enabled).toBe(false);
		// Without the experimental full support Biome formats only a .svelte file's script, not its markup and style.
		expect(biome.html.experimentalFullSupportEnabled).toBe(true);
		expect(biome.html.formatter.enabled).toBe(true);
		// Biome itself answers, for a path given on stdin, whether it would format it.
		const ignored = (file: string): boolean =>
			spawnSync(path.join(root, 'node_modules/.bin/biome'), ['format', `--stdin-file-path=${file}`], {
				cwd: root,
				input: '',
				encoding: 'utf8'
			}).stderr.includes('is ignored');
		const excluded = biome.files.includes
			.filter((glob) => glob.startsWith('!'))
			.map((glob) => glob.slice(1).replace('**/*', 'x').replace('/**', '/x.ts'));
		expect(excluded.length).toBeGreaterThan(7);
		for (const file of excluded) expect({ file, ignored: ignored(file) }).toEqual({ file, ignored: true });
		for (const file of ['src/lib/at.ts', 'src/routes/+layout.svelte', 'vercel.json', '.github/workflows/ci.yml'])
			expect({ file, ignored: ignored(file) }).toEqual({ file, ignored: false });
	});
```

  The two `replace` calls turn `!**/*.md` into `x.md` and `!design/**` into `design/x.ts`. `!package.json` stays `package.json`.

- [ ] **Step 2: Run it and see it fail.**
  Run: `npx -y pnpm@10.28.0 exec vitest run src/lib/tooling-config.test.ts -t 'hold every file to Biome'`
  Expected: FAIL. `format:check` is still `prettier --check .`, and `biome.json` doesn't exist yet. Record the output in your report.

- [ ] **Step 3: Install Biome and remove Prettier.**

```bash
npx -y pnpm@10.28.0 add -D --save-exact @biomejs/biome@2.6.11
npx -y pnpm@10.28.0 remove prettier prettier-plugin-svelte
git rm -q .prettierrc .prettierignore
```

  Then set the two scripts in `package.json`, in the same position:

```json
		"format": "biome format --write .",
		"format:check": "biome format .",
```

  The file uses tabs; keep its indentation and its trailing newline.

- [ ] **Step 4: Write `biome.json`** at the repository root, exactly:

```json
{
	"$schema": "./node_modules/@biomejs/biome/configuration_schema.json",
	"root": true,
	"vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
	"files": {
		"includes": [
			"**",
			"!package.json",
			"!pnpm-lock.yaml",
			"!src/lib/data/**",
			"!design/**",
			"!src/lib/styles/generated/**",
			"!docs/api/**",
			"!static/**",
			"!**/*.md"
		]
	},
	"formatter": { "indentStyle": "tab", "lineWidth": 120 },
	"javascript": { "formatter": { "quoteStyle": "single", "trailingCommas": "none" } },
	"css": { "formatter": { "quoteStyle": "single" } },
	"html": {
		"experimentalFullSupportEnabled": true,
		"formatter": { "enabled": true, "indentScriptAndStyle": true, "selfCloseVoidElements": "always" }
	},
	"linter": { "enabled": false },
	"assist": { "enabled": false }
}
```

- [ ] **Step 5: Give `biome.json` its owner.** In `features.toml`, in the `tooling` feature's `code` list, replace `".prettierrc", ".prettierignore",` with `"biome.json",`.

- [ ] **Step 6: Run the test and see it pass.**
  Run: `npx -y pnpm@10.28.0 exec vitest run src/lib/tooling-config.test.ts`
  Expected: PASS, the whole file.

- [ ] **Step 7: Show the test can fail on the config.**
  1. Remove `"!design/**",` from `biome.json`.
  2. Rerun Step 6. Expect a failure that names `design/x.ts`.
  3. Restore the line exactly; `git diff biome.json` must show only the new file as written in Step 4.
  4. Record the failure in your report.

- [ ] **Step 8: Commit the configuration** (the files are not reformatted yet):

```bash
git add -A biome.json package.json pnpm-lock.yaml src/lib/tooling-config.test.ts features.toml .prettierrc .prettierignore
git commit -m "build: Biome 2.6.11 formats the repository instead of Prettier (#275)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 9: Reformat, in a commit of its own.**

```bash
node_modules/.bin/biome format --write .
node_modules/.bin/biome format .     # expect: "No fixes applied"
git diff --stat | tail -1
```

  Record the counts per extension:

```bash
for e in svelte ts css json yml html; do echo "$e $(git diff --name-only -- "*.$e" | wc -l)"; done
```

  Every changed path must be outside the excluded list: no `.md` file, no `package.json`, nothing under `src/lib/data`, `design`, `src/lib/styles/generated` or `static`. Check with:

```bash
git diff --name-only | grep -E '\.md$|package\.json|^src/lib/data/|^design/|^src/lib/styles/generated/|^static/'
```

  It must print nothing.

- [ ] **Step 10: Show the pages don't change.** Compile every changed `.svelte` file before and after the reformat, and compare the output. Write this script to `/private/tmp/claude-501/s/995649859434/scratchpad/svelte-compare.mjs`. It is outside the repository, so it doesn't break the TypeScript-only rule.

```js
// Compile each changed .svelte file at HEAD and in the working tree (client and server) and compare the output.
// "whitespace" = equal once runs of spaces, tabs and newlines are collapsed to one space.
import { compile } from '/Users/jrm/Projects/my-svelte-app/node_modules/svelte/src/compiler/index.js';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const W = '/Users/jrm/Projects/my-svelte-app';
const files = execFileSync('git', ['diff', '--name-only', '--', '*.svelte'], { cwd: W, encoding: 'utf8' }).split('\n').filter(Boolean);
const out = (src, f, generate) => { const r = compile(src, { filename: f, generate }); return r.js.code + '\n/*css*/' + (r.css?.code ?? ''); };
const squash = (s) => s.replace(/\s+/g, ' ');
const tally = { identical: 0, whitespace: [], different: [] };
for (const f of files) {
  const before = execFileSync('git', ['show', `HEAD:${f}`], { cwd: W, encoding: 'utf8' });
  const after = readFileSync(`${W}/${f}`, 'utf8');
  const pairs = ['client', 'server'].map((g) => [out(before, f, g), out(after, f, g)]);
  if (pairs.every(([a, b]) => a === b)) tally.identical++;
  else if (pairs.every(([a, b]) => squash(a) === squash(b))) tally.whitespace.push(f);
  else tally.different.push(f);
}
console.log(`changed .svelte files: ${files.length}; identical output: ${tally.identical}`);
console.log(`whitespace only: ${tally.whitespace.length}`, tally.whitespace);
console.log(`DIFFERENT: ${tally.different.length}`, tally.different);
```

  Run: `node /private/tmp/claude-501/s/995649859434/scratchpad/svelte-compare.mjs`
  Expected: `DIFFERENT: 0`. Also run `grep -rnE 'white-space:[[:space:]]*pre' src`, which must print nothing. If `DIFFERENT` is not 0, stop and report the files with status BLOCKED: don't commit the reformat. Put the script's full output in your report; it is the PR's evidence.

- [ ] **Step 11: Commit the reformat on its own:**

```bash
git add -A
git commit -m "style: reformat with Biome (#275)" -m "Layout only: every changed component compiles to the same output, apart from whitespace in re-wrapped text, which HTML collapses." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

  Make sure `git status --short` was clean apart from the formatter's changes before you run `git add -A`.

- [ ] **Step 12: Update the exact-text test.**
  - Run `npx -y pnpm@10.28.0 test`. Expect exactly one failure, `src/routes/shell.test.ts` "app.html … sets the language…", on `display: contents`.
  - In `src/routes/shell.test.ts:82`, change the expected text to `'<div style="display: contents;">%sveltekit.body%</div>'`.
  - Confirm `src/app.html` now holds exactly that line: `grep -n 'display: contents' src/app.html`.
  - Run `npx -y pnpm@10.28.0 test` again. Expect all tests to pass.

- [ ] **Step 13: Run the full local checks.**

```bash
npx -y pnpm@10.28.0 run check
npx -y pnpm@10.28.0 run lint
npx -y pnpm@10.28.0 run format:check
npx -y pnpm@10.28.0 run check:ts-only
npx -y pnpm@10.28.0 run test:coverage
npx -y pnpm@10.28.0 run build
python3.14 ../control-tower/scripts/features.py --root .
```

  Each must exit 0. Record a one-line result for each.

- [ ] **Step 14: Commit the test change:**

```bash
git add src/routes/shell.test.ts
git commit -m "test: app.html as Biome writes it (#275)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The docs describe Biome

**Files:**
- Modify: `docs/specs/tooling.md:4,23,44,53-55,156-157`, `AGENTS.md:4`, `docs/development.md:32,102`, `docs/workflows.md:37`, `docs/quality/README.md:16,40`, `docs/specs/design-tokens.md:20`, `.gitattributes:2`, `docs/adr/0007-strict-typescript.md` (a dated clarification only)
- Don't touch: `CHANGELOG.md` (curated at release time), `docs/overview.md` (its line 138 is history), ADR-019 and `docs/adr/README.md` (the controller sets Accepted), `docs/designs/`.

**Interfaces:**
- Consumes from Task 1: the test title `hold every file to Biome except what biome.json leaves out`, the scripts, and `biome.json`'s settings, as listed in Global Constraints.

- [ ] **Step 1: Update `docs/specs/tooling.md`.**
  - Line 4: the file list names `biome.json` instead of `.prettierrc`, `.prettierignore`.
  - Line 23, the Formatting row: `Biome only (\`biome.json\`); ESLint carries \`eslint-config-prettier\` and no style rules.`
  - Line 44: "the two Prettier configs" becomes "`eslint-config-prettier` and eslint-plugin-svelte's `prettier` config, which switch off formatting rules".
  - Lines 53-55: replace the Prettier paragraph with a Biome one. It covers:
    - tabs, single quotes in JS and CSS, no trailing commas, width 120;
    - `.svelte` files formatted whole through `html.experimentalFullSupportEnabled` (experimental, ADR-019), with `<script>`/`<style>` indented and void elements self-closed;
    - the linter and assists off;
    - what `biome.json` leaves out: `package.json`, the lockfile, generated data and styles, `design/`, `static/`, `docs/api/` and all Markdown, plus git-ignored files;
    - Biome pinned exactly;
    - and keep `.gitattributes keeps text files LF.`
  - Lines 156-157: the statement becomes "`pnpm run format:check` runs Biome over every file except those `biome.json` leaves out; its linter is off and `.svelte` files are formatted whole." Cite `` `src/lib/tooling-config.test.ts::the static checks::hold every file to Biome except what biome.json leaves out` `` on the next line, in the same form as its neighbours.

- [ ] **Step 2: Update the other docs.**
  - `AGENTS.md:4`: "Formatting is Prettier's (`.prettierrc`; …)" becomes "Formatting is Biome's (`biome.json`, ADR-019; `pnpm run format`, CI runs `pnpm run format:check`)", keeping the rest of the sentence.
  - `docs/development.md:32`: the table row says Biome; keep the column alignment. At `:102`, link [Biome](https://biomejs.dev) instead of Prettier for format.
  - `docs/workflows.md:37`: the comment becomes `# Biome`.
  - `docs/quality/README.md:16`: the Formatting row says Biome. At `:40`, "typescript-eslint strict and Prettier in CI" becomes "… and Biome in CI".
  - `docs/specs/design-tokens.md:20`: "`design/` and `generated/` are in `.prettierignore`" becomes "… are left out of `biome.json`".
  - `.gitattributes:2`: "Prettier expects LF" becomes "Biome writes LF".

- [ ] **Step 3: Add a clarification to ADR-007.** Directly under its `- **Component:**` line in `docs/adr/0007-strict-typescript.md`, add:

```markdown
- **Clarified 2026-12-17:** formatting is Biome's since ADR-019 (`biome.json` in place of `.prettierrc`); this ADR's decision, strict TypeScript, is unchanged.
```

  Change nothing else in the ADR.

- [ ] **Step 4: Check for leftovers.**
  Run: `git grep -n -i prettier -- . ':!pnpm-lock.yaml' ':!CHANGELOG.md' ':!docs/designs' ':!docs/adr/0019-biome-formats-the-repository.md'`
  Expected hits only:
  - `eslint.config.ts` (`eslint-config-prettier`, `svelte.configs.prettier`, and its comment, which you change to "formatting is left to Biome");
  - `package.json` (`eslint-config-prettier`);
  - the new `docs/specs/tooling.md` lines that name `eslint-config-prettier`;
  - ADR-007's original lines and its clarification;
  - `docs/overview.md:138`.

  Fix any other hit.

- [ ] **Step 5: Run the checks.**

```bash
node_modules/.bin/biome format .
python3.14 ../control-tower/scripts/features.py --root .
npx -y pnpm@10.28.0 exec vitest run src/lib/tooling-config.test.ts src/lib/overview
```

  Expect no Biome fixes, features OK (the cited test must resolve), and the tests passing.

- [ ] **Step 6: Commit.**

```bash
git add -A docs AGENTS.md .gitattributes eslint.config.ts
git commit -m "docs: the specs and guides describe Biome (#275)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## After the tasks (controller)

1. **The last commit:**
   - ADR-019's status becomes `Accepted`, in the front matter, with an `- **Accepted:** 2026-12-17, by the owner's merge of the pull request for #275.` line;
   - its row in `docs/adr/README.md` becomes `Accepted`;
   - `'ADR-019': 'Code'` goes into `ADR_THEMES` in `src/lib/overview/adr.ts`;
   - `docs/designs/275-biome-formatter*.md` are deleted.
2. Push and open the PR with `Closes #275`, including the Step 10 evidence.
3. Show the check failing: push a temporary unformatted `.ts` file that ESLint accepts, see CI's format step fail, then revert it.
4. After the merge, a follow-up PR adds the squash commit to `.git-blame-ignore-revs`.
