<script lang="ts">
	// The case summary bar (#203): company · KvK number · SBI · sector · country set, each a link to where it is edited
	// on the page. Analysts jump back and forth, so this replaces a step-by-step wizard.
	import type { CaseView } from '#lib/valuation/case-view';
	import type { KvkExtract } from '#lib/valuation/kvk';

	let {
		extract,
		view,
		industry,
		countrySet,
		leaveHref
	}: {
		extract: KvkExtract;
		view: CaseView;
		industry: string | null;
		countrySet: string | null;
		leaveHref: string;
	} = $props();

	const sbi = $derived(view.included.length > 0 ? view.included.map((c) => c.code).join(', ') : 'none included');
</script>

<nav class="case-bar" aria-label="Case">
	<span class="label">Case</span>
	<ol>
		<li>
			<a href="#case-activities"><strong>{extract.name}</strong></a>
		</li>
		<li><a href="#case-activities">KvK {extract.kvk}</a></li>
		<li><a href="#case-activities">SBI {sbi}</a></li>
		<li>
			<a href="#case-sector"
				>{industry ?? 'No sector'}{#if view.needsReason}
					<span class="flag"> (not the suggested sector{view.reasonMissing ? ', no reason given' : ''})</span>
				{/if}</a
			>
		</li>
		<li><a href="#country-set">{countrySet ?? 'Country set'}</a></li>
	</ol>
	<a class="leave" href={leaveHref}>Leave the case</a>
</nav>

<style>
	.case-bar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		align-items: baseline;
		margin: var(--space-3) 0;
		padding: var(--space-2) var(--space-4);
		background: var(--information-bg);
		border: var(--border-width) solid var(--information-border);
		border-radius: var(--radius-md);
	}
	.label {
		font-weight: var(--weight-semibold);
	}
	ol {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li + li::before {
		content: '·' / '';
		margin-right: var(--space-2);
		color: var(--text-secondary);
	}
	.flag {
		color: var(--text-primary);
		font-size: var(--text-sm);
	}
	.leave {
		margin-left: auto;
		font-size: var(--text-sm);
	}
</style>
