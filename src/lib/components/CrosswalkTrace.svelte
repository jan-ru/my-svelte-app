<script lang="ts">
	// The forward chain from one SBI 2025 code to the Damodaran industries, on the /classification page.
	// The answer (the industries) comes first; the hops that lead to it are summarised on one line and folded away.
	import { MAX_SELECTION } from '#lib/catalog';
	import {
		STEPS,
		chainSummary,
		confidence,
		formatCompanies,
		formatShare,
		naceCode,
		splitMatches,
		type Item,
		type Match,
		type StepKey,
		type Trace
	} from '#lib/crosswalk';

	let { trace }: { trace: Trace } = $props();

	const split = $derived(splitMatches(trace.damodaran));
	const fit = $derived(confidence(trace.damodaran));
	const chain = $derived(chainSummary(trace));
	const widest = $derived(Math.max(trace.damodaran[0]?.share ?? 0, 0.0001));

	const notes: Readonly<Record<StepKey, { readonly label: string; readonly note: string }>> = {
		nace21: { label: 'NACE Rev. 2.1', note: 'The first four digits of SBI 2025 are NACE Rev. 2.1.' },
		nace2: { label: 'NACE Rev. 2 (= SBI 2008)', note: 'Via the CBS conversion table SBI 2025 to SBI 2008.' },
		isic4: { label: 'ISIC Rev. 4', note: 'A NACE Rev. 2 class is an ISIC Rev. 4 class or a subdivision of one.' },
		isic31: { label: 'ISIC Rev. 3.1', note: 'Via the UN correspondence table ISIC Rev. 4 to Rev. 3.1.' },
		naics: { label: 'NAICS 2002 (US)', note: 'Via the UN correspondence table ISIC Rev. 3.1 to NAICS 2002.' },
		sic: { label: 'SIC 1987 (US)', note: 'Via the US Census table NAICS 2002 to SIC 1987.' }
	};
</script>

{#snippet row(m: Match, checked: boolean)}
	<li>
		<label class="pick">
			<input type="checkbox" name="i" value={m.industry} {checked} />
			<span class="sr-only">Compare {m.industry}</span>
		</label>
		<a class="label" href={`/?i=${encodeURIComponent(m.industry)}`}>{m.industry}</a>
		<span class="track" aria-hidden="true"><span class="bar" style="width: {(100 * m.share) / widest}%"></span></span>
		<span class="value">{formatCompanies(m.companies)} · {formatShare(m.share)}</span>
	</li>
{/snippet}

<section aria-labelledby="start">
	<h2 id="start">SBI 2025 <code>{trace.start.code}</code>: {trace.start.title}</h2>

	<p class="chain" aria-label="Mapping chain">
		<span>SBI <code>{trace.start.code}</code></span>
		{#each chain as step (step.key)}
			<span aria-hidden="true">→</span>
			<span>{step.label}: {step.count}</span>
		{/each}
	</p>

	<h3>Damodaran industries</h3>
	{#if trace.damodaran.length === 0 || !fit}
		<p>No companies in the NYU list share these SIC codes.</p>
	{:else}
		<p class="fit fit-{fit.level}">Best match {formatShare(fit.share)} · {fit.label}</p>
		<form method="get" action="/">
			<ul class="bars" aria-label="Damodaran industries, companies and share">
				{#each split.top as m, i (m.industry)}
					{@render row(m, i === 0)}
				{/each}
			</ul>
			{#if split.rest.length > 0}
				<details>
					<summary>Show all <span class="count">({split.rest.length} more)</span></summary>
					<ul class="bars">
						{#each split.rest as m (m.industry)}
							{@render row(m, false)}
						{/each}
					</ul>
				</details>
			{/if}
			<p class="actions">
				<button type="submit">Compare selected industries</button>
				<span class="note">Up to {MAX_SELECTION}. Counts can be fractional where a group SIC code is split.</span>
			</p>
		</form>
	{/if}

	<h3 id="nace">NACE</h3>
	{#if trace.nace.length === 0}
		<p>No NACE class under this code.</p>
	{:else}
		{@const many = trace.nace.length > 12}
		<details class="nace" open={!many}>
			<summary>NACE Rev. 2.1 and Rev. 2 side by side <span class="count">({trace.nace.length} classes)</span></summary>
			<table aria-labelledby="nace">
				<thead>
					<tr>
						<th scope="col">NACE Rev. 2.1 (= SBI 2025)</th>
						<th scope="col">NACE Rev. 2 (= SBI 2008)</th>
					</tr>
				</thead>
				<tbody>
					{#each trace.nace as pair (pair.nace21.code)}
						<tr>
							<td><code>{naceCode(pair.nace21.code)}</code> {pair.nace21.title}</td>
							<td>
								{#if pair.nace2.length === 0}
									<span class="note">No match in the conversion table</span>
								{:else}
									{#each pair.nace2 as n (n.code)}
										<span class="nace2"><code>{naceCode(n.code)}</code> <span lang="nl">{n.title}</span></span>
									{/each}
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<p class="note">NACE Rev. 2 titles are the Dutch SBI 2008 titles from the CBS conversion table.</p>
		</details>
	{/if}

	<details class="steps">
		<summary>How the code was mapped</summary>
		{#each STEPS as { key } (key)}
			{@const items: readonly Item[] = trace[key]}
			<details open={key === 'sic' ? false : items.length <= 12}>
				<summary>{notes[key].label} <span class="count">({items.length})</span></summary>
				<p class="note">{notes[key].note}</p>
				{#if items.length === 0}
					<p>No match in the correspondence table.</p>
				{:else}
					<ul>
						{#each items as item (item.code)}
							<li>
								{#if key === 'sic'}
									<a href={`/companies?sic=${item.code}`}><code>{item.code}</code></a>
								{:else}
									<code>{item.code}</code>
								{/if}{#if item.title}
									&nbsp;<span lang={key === 'nace2' ? 'nl' : undefined}>{item.title}</span>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</details>
		{/each}
	</details>
</section>

<style>
	details {
		margin: var(--space-2) 0;
	}
	summary {
		font-weight: var(--weight-semibold);
		color: var(--text-primary);
	}
	.steps > details {
		margin-left: var(--space-4);
	}
	table {
		border-collapse: collapse;
		width: 100%;
		font-size: var(--text-sm);
		margin: var(--space-2) 0;
	}
	th,
	td {
		text-align: left;
		vertical-align: top;
		padding: var(--space-1) var(--space-2);
		border-bottom: var(--border-width) solid var(--border-subtle);
	}
	.nace2 {
		display: block;
	}
	.count,
	.note {
		color: var(--text-secondary);
		font-weight: var(--weight-regular);
	}
	.chain {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		font-size: var(--text-sm);
		color: var(--text-secondary);
	}
	.fit {
		display: inline-block;
		padding: 2px 10px;
		font-size: var(--text-sm);
		border-radius: var(--radius-pill);
		border: 1px solid var(--border-strong);
	}
	.fit-clear {
		background: var(--information-bg);
		border-color: var(--information-border);
	}
	.fit-weak {
		background: var(--critical-bg);
		border-color: var(--critical-border);
	}
	.bars {
		list-style: none;
		margin: var(--space-3) 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
	}
	.bars li {
		display: grid;
		grid-template-columns: auto minmax(8rem, 16rem) 1fr minmax(8rem, auto);
		gap: var(--space-3);
		align-items: center;
		font-size: var(--text-sm);
	}
	.track {
		display: block;
		height: 0.9rem;
		background: var(--surface-group);
		border-radius: var(--radius-sm);
		overflow: hidden;
	}
	.bar {
		display: block;
		height: 100%;
		background: var(--color-primary);
	}
	.value {
		text-align: right;
		color: var(--text-secondary);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
	}
</style>
