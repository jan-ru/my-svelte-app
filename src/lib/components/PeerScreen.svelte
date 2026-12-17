<!-- The peer-group screen (#205): companies by sector and country, with a live total of the ticked rows and columns. -->
<script lang="ts">
	import Callout from './Callout.svelte';
	import { formatShare } from '../crosswalk';
	import { plural } from '../plural';
	import { SMALL_SAMPLE, isSmall, selectionTotal, type PeerScreen } from '../valuation/peer-screen';

	let { screen, setLabel }: { screen: PeerScreen; setLabel: string } = $props();

	// the chosen sector and every country start ticked; a new screen (another sector or set) starts again
	let rowTicks = $derived(screen.rows.map((r) => r.core));
	let columnTicks = $derived(screen.columns.map(() => true));
	const total = $derived(selectionTotal(screen, rowTicks, columnTicks));
	const sectors = $derived(rowTicks.filter(Boolean).length);
	const countries = $derived(
		screen.columns.reduce((n, col, c) => (columnTicks[c] === true ? n + col.countries.length : n), 0)
	);
	// with the own country outside the set there is no core cell, so the whole chosen row is marked
	const ownColumn = $derived(screen.columns.some((c) => c.core));
	const count = (n: number): string => (n === 0 ? '–' : n.toLocaleString('en'));
</script>

<section aria-labelledby="peer-screen-title">
	<h2 id="peer-screen-title">Peer group</h2>
	<p class="meta">
		Companies in the NYU company list by sector and by country of the set ({setLabel}). {screen.industry} comes first;
		the sectors under it overlap it most in SIC codes: the share of its companies' codes that they also hold. Tick
		sectors and countries to size a peer group.
	</p>
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th scope="col">Sector</th>
					{#each screen.columns as column, c (column.label)}
						<th scope="col" class="num" class:core={column.core}>
							<label>
								<input
									type="checkbox"
									checked={columnTicks[c]}
									onchange={(e) => (columnTicks = columnTicks.with(c, e.currentTarget.checked))}
								/>
								{column.label}
							</label>
						</th>
					{/each}
					<th scope="col" class="num">Total</th>
				</tr>
			</thead>
			<tbody>
				{#each screen.rows as row, r (row.industry)}
					<tr class:core={row.core}>
						<th scope="row">
							<label>
								<input
									type="checkbox"
									checked={rowTicks[r]}
									onchange={(e) => (rowTicks = rowTicks.with(r, e.currentTarget.checked))}
								/>
								{row.industry}
							</label>
							{#if row.overlap !== null}
								<small>{formatShare(row.overlap)} overlap in SIC codes</small>
							{/if}
						</th>
						{#each row.cells as n, c (c)}
							<td
								class="num"
								class:small={isSmall(n)}
								class:core={row.core && (screen.columns[c]?.core === true || !ownColumn)}
							>
								{count(n)}
							</td>
						{/each}
						<td class="num">{count(row.total)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="selection" aria-live="polite">
		<strong>Selected: {total.toLocaleString('en')} {plural(total, 'company', 'companies')}</strong>
		in {sectors}
		{plural(sectors, 'sector', 'sectors')} and {countries}
		{plural(countries, 'country', 'countries')}.
	</p>
	{#if total < SMALL_SAMPLE}
		<Callout variant="critical">
			Fewer than {SMALL_SAMPLE} companies is a small sample for a peer group. Tick a neighbouring sector, or widen the
			country set.
		</Callout>
	{/if}
	<p class="meta">
		Counts in italics are below {SMALL_SAMPLE}. The highlighted cell is {screen.industry}{ownColumn
			? ' in the company’s own country'
			: ''}.{#if screen.emptyCountries > 0}
			{screen.emptyCountries}
			{plural(screen.emptyCountries, 'country', 'countries')} of the set {plural(screen.emptyCountries, 'has', 'have')}
			no company in these sectors.
		{/if}
	</p>
</section>

<style>
	h2 {
		font-size: var(--text-lg);
		margin: var(--space-4) 0 var(--space-2);
	}
	.meta {
		color: var(--text-secondary);
		margin: var(--space-2) 0;
		font-size: var(--text-sm);
	}
	.scroll {
		overflow-x: auto;
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	table {
		width: 100%;
		font-size: var(--text-sm);
	}
	label {
		display: inline-flex;
		gap: var(--space-1);
		align-items: center;
		cursor: pointer;
	}
	th small {
		display: block;
		color: var(--text-secondary);
		font-weight: var(--weight-regular);
	}
	.num {
		text-align: right;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
	}
	thead th.num label {
		justify-content: flex-end;
	}
	tr.core th {
		font-weight: var(--weight-semibold);
	}
	td.core {
		background: var(--surface-group);
		font-weight: var(--weight-semibold);
	}
	td.small {
		font-style: italic;
		color: var(--text-secondary);
	}
	.selection {
		margin: var(--space-2) 0;
	}
</style>
