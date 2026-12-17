<script lang="ts">
	// The case's classification and sector (#203), inside the valuation page's form: the activities read from the KvK
	// extract with the SBI 2025 classes each stands for (the main activity's included by default), and the Damodaran
	// sectors those classes lead to, through the same chain as /classification. A sector other than the suggested one
	// asks for a reason, which goes into the case file.
	import { formatCompanies, formatShare } from '#lib/crosswalk';
	import { encodeCase, MAX_REASON } from '#lib/valuation/case';
	import type { CaseView, SbiVersion } from '#lib/valuation/case-view';
	import type { KvkExtract } from '#lib/valuation/kvk';
	import Callout from './Callout.svelte';

	let {
		extract,
		view,
		industry,
		why,
		useHref,
		caseFileHref
	}: {
		extract: KvkExtract;
		view: CaseView;
		industry: string | null;
		why: string;
		/** The page with this sector chosen and no reason (the suggested sectors' links). */
		useHref: (industry: string) => string;
		caseFileHref: string;
	} = $props();

	const VERSION: Readonly<Record<SbiVersion, string>> = {
		'2025': 'SBI 2025',
		'2008': 'SBI 2008, converted',
		unknown: 'SBI 2008 or 2025: check'
	};
	const included = $derived(new Set(view.included.map((c) => c.code)));
	const top = $derived(view.matches.slice(0, 5));
</script>

<input type="hidden" name="case" value={encodeCase(extract)} />
<!-- an empty value keeps "none included" apart from "the default" when every box is cleared -->
<input type="hidden" name="sbi" value="" />

<section class="case" aria-labelledby="case-activities">
	<h2 id="case-activities">Activities on the KvK extract</h2>
	<p class="note">
		The main activity's SBI 2025 classes are included. Include a secondary activity's classes, or add a class by its
		code.
	</p>
	<ul class="activities">
		{#each view.activities as a (a.activity.code)}
			<li>
				<p class="activity">
					<code>{a.activity.code}</code>
					{a.activity.title || '(no description)'}
					<span class="tag">{a.activity.main ? 'Main activity' : 'Secondary'}</span>
					<span class="version">{VERSION[a.version]}</span>
					<a href={`/classification?q=${encodeURIComponent(a.class4)}`} target="_blank" rel="noopener"
						>Change code<span class="sr-only"> {a.activity.code} (opens the classification search)</span></a
					>
				</p>
				{#if a.candidates.length === 0}
					<p class="note">No SBI 2025 class found for this code. Add one below.</p>
				{:else}
					<ul class="classes">
						{#each a.candidates as c (c.code)}
							<li>
								<label
									><input type="checkbox" name="sbi" value={c.code} checked={included.has(c.code)} />
									<code>{c.code}</code>
									{c.title}</label
								>
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{/each}
	</ul>
	{#each view.included.filter(
		(c) => !view.activities.some((a) => a.candidates.some((x) => x.code === c.code))
	) as c (c.code)}
		<label class="added"
			><input type="checkbox" name="sbi" value={c.code} checked /> <code>{c.code}</code> {c.title} (added)</label
		>
	{/each}
	<p class="add">
		<label for="sbi-add">Add an SBI 2025 class</label>
		<input id="sbi-add" name="sbi" inputmode="numeric" pattern={'[0-9.]{4,5}'} maxlength="5" placeholder="e.g. 6201" />
		<a href="/classification" target="_blank" rel="noopener">Search the classification</a>
	</p>
	{#if view.unknown.length > 0}
		<Callout variant="critical">Not an SBI 2025 class, so left out: {view.unknown.join(', ')}.</Callout>
	{/if}
</section>

<section class="case" aria-labelledby="case-sector">
	<h2 id="case-sector">Sector from the SBI codes</h2>
	{#if top.length === 0 || !view.fit}
		<p>The included classes reach no Damodaran sector. Include another class, or choose a sector below.</p>
	{:else}
		<p class="fit">Best match {formatShare(view.fit.share)} · {view.fit.label}</p>
		<ul class="matches" aria-label="Damodaran sectors, companies and share">
			{#each top as m (m.industry)}
				<li>
					{#if m.industry === industry}
						<strong>{m.industry}</strong> (chosen)
					{:else}
						<a href={useHref(m.industry)}>{m.industry}</a>
					{/if}
					<span class="value">{formatCompanies(m.companies)} · {formatShare(m.share)}</span>
				</li>
			{/each}
		</ul>
		<p class="note">Choose one of these, or any sector in the list above.</p>
	{/if}
	{#if view.needsReason}
		<p class="reason">
			<label for="why">Why {industry} rather than {view.suggested}?</label>
			<input id="why" name="why" value={why} maxlength={MAX_REASON} required placeholder="One line for the case file" />
		</p>
		{#if view.reasonMissing}
			<Callout variant="critical">Give a reason for the sector, then Update. It goes into the case file.</Callout>
		{/if}
	{/if}
	<p><a href={caseFileHref}>Download the case</a> <span class="note">(Markdown, for the valuation file)</span></p>
</section>

<style>
	.case {
		margin: var(--space-4) 0;
		padding: var(--space-3) var(--space-4);
		background: var(--surface-card);
		border: var(--border-width) solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	h2 {
		font-size: var(--text-lg);
		margin: 0 0 var(--space-2);
	}
	.note,
	.version,
	.value {
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	.activities,
	.classes,
	.matches {
		list-style: none;
		padding: 0;
		margin: var(--space-2) 0;
	}
	.classes {
		padding-left: var(--space-6);
	}
	.activity {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: baseline;
		margin: var(--space-2) 0 var(--space-1);
	}
	.tag {
		font-size: var(--text-xs);
		font-weight: var(--weight-semibold);
	}
	.add,
	.reason {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.reason input {
		flex: 1 1 20rem;
	}
	.added {
		display: block;
		margin: var(--space-1) 0;
	}
	.matches li {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: baseline;
	}
</style>
