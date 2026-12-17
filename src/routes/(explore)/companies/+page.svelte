<script lang="ts">
	import type { PageProps } from './$types';
	import Icon from '#lib/components/Icon.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import { PREVIEW_ROWS, countOf, financialsLink, isFiltered, narrowHref, pageHref } from '#lib/companies';
	import { quoteLink } from '#lib/quote';

	let { data }: PageProps = $props();

	const filtered = $derived(isFiltered(data.filters));
</script>

<svelte:head>
	<title>Companies – Fetch valuation multiples</title>
	<meta
		name="description"
		content="Listed companies in the NYU Stern (Damodaran) industry data, by industry, SIC code and country."
	/>
</svelte:head>

{#snippet cell(key: string, value: string)}
	{#if data.interactive}
		<a href={narrowHref(data.filters, key, value)}>{value}</a>
	{:else}
		{value}
	{/if}
{/snippet}

<main>
	<h1>Companies</h1>
	<p class="lede">
		The listed companies in the NYU Stern (Damodaran) company list, with the industry and
		<abbr title="Standard Industrial Classification">SIC</abbr> code each one is filed under.
	</p>

	{#if data.interactive}
		<form method="get">
			<label for="industry">Industry</label>
			<select id="industry" name="industry">
				<option value="">All industries</option>
				{#each data.industries as name (name)}
					<option value={name} selected={name === data.filters.industry}>{name}</option>
				{/each}
			</select>

			<label for="sector">Sector</label>
			<select id="sector" name="sector">
				<option value="">All sectors</option>
				{#each data.sectors as name (name)}
					<option value={name} selected={name === data.filters.sector}>{name}</option>
				{/each}
			</select>

			<label for="region">Region</label>
			<select id="region" name="region">
				<option value="">All regions</option>
				{#each data.regions as name (name)}
					<option value={name} selected={name === data.filters.region}>{name}</option>
				{/each}
			</select>

			<label for="country">Country</label>
			<select id="country" name="country">
				<option value="">All countries</option>
				{#each data.result.countries as [name, count] (name)}
					<option value={name} selected={name === data.filters.country}>{name} ({count.toLocaleString('en')})</option>
				{/each}
			</select>

			<label for="q">Name or ticker</label>
			<input id="q" name="q" type="search" value={data.filters.q} maxlength="100" />

			{#if data.filters.sic}
				<input type="hidden" name="sic" value={data.filters.sic} />
			{/if}
			<button type="submit">Show</button>
			{#if filtered}
				<a class="button" href="/companies">Reset filters</a>
			{/if}
		</form>
	{:else}
		<LoginPrompt from="/companies">to filter and page through all companies.</LoginPrompt>
	{/if}

	{#if data.filters.sic}
		<p class="note">
			Only companies with SIC code <code>{data.filters.sic}</code>{data.sicTitle ? ` (${data.sicTitle})` : ''}.
			<a href={pageHref(data.filters, 1, 'sic')}>Remove this filter</a>
		</p>
	{/if}

	{#if data.unknownIndustry}
		<p role="status">Unknown industry “{data.filters.industry}”.</p>
	{:else}
		<p role="status" class="note">
			{data.result.total.toLocaleString('en')}
			{data.result.total === 1 ? 'company' : 'companies'}{#if data.result.total > 0}
				in {countOf(data.result.distinct.industries, 'industry', 'industries')},
				{countOf(data.result.distinct.sectors, 'sector', 'sectors')},
				{countOf(data.result.distinct.regions, 'region', 'regions')},
				{countOf(data.result.distinct.subGroups, 'sub group', 'sub groups')} and
				{countOf(data.result.distinct.exchanges, 'exchange', 'exchanges')}
			{/if}.
			{#if data.result.pages > 1}
				Page {data.result.page} of {data.result.pages}.
			{/if}
		</p>
		{#if data.preview}
			<p class="note">Showing the first {PREVIEW_ROWS} companies.</p>
		{/if}

		{#if data.result.rows.length > 0}
			<table>
				<thead>
					<tr>
						<th scope="col">Company</th>
						<th scope="col">Ticker</th>
						<th scope="col">SIC</th>
						<th scope="col">Industry</th>
						<th scope="col">Sector</th>
						<th scope="col">Region</th>
						<th scope="col">Country</th>
						{#if data.interactive}
							<th scope="col">Financials</th>
						{/if}
					</tr>
				</thead>
				<tbody>
					{#each data.result.rows as c (c.ticker + c.name)}
						{@const q = quoteLink(c.ticker, c.name)}
						<tr>
							<th scope="row">{c.name}</th>
							<td>
								{#if q}
									<a href={q.url} target="_blank" rel="noopener noreferrer"
										>{c.ticker}<Icon name="external" label="(opens in a new tab)" /></a
									>
									<small
										class="src"
										title={`${q.source === 'YF' ? 'Yahoo' : 'Google'} Finance${q.search ? ' search' : ''}`}
										>{q.source}{q.search ? ' search' : ''}</small
									>
								{:else}
									{c.ticker}
								{/if}
							</td>
							<td>
								{#if c.sic}
									{#if data.interactive}
										<a href={narrowHref(data.filters, 'sic', c.sic)}><code>{c.sic}</code></a>
									{:else}
										<code>{c.sic}</code>
									{/if}
								{/if}
							</td>
							<td>
								{@render cell('industry', c.industry)}
								{#if data.interactive}
									<a
										class="src"
										href={`/?i=${encodeURIComponent(c.industry)}`}
										aria-label={`Multiples for ${c.industry}`}
										title="Valuation multiples for this industry"
										>multiples</a
									>
								{/if}
							</td>
							<td>{@render cell('sector', c.sector)}</td>
							<td>{@render cell('region', c.region)}</td>
							<td>{@render cell('country', c.country)}</td>
							{#if data.interactive}
								{@const financials = financialsLink(c)}
								<td>
									{#if financials}
										<a class="button" href={financials} aria-label={`Financials for ${c.name}`}>Financials</a>
									{/if}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>

			{#if data.result.pages > 1}
				<nav class="pager" aria-label="Pages">
					{#if data.result.page > 1}
						<a href={pageHref(data.filters, data.result.page - 1)} rel="prev">Previous</a>
					{/if}
					<span class="note">Page {data.result.page} of {data.result.pages}</span>
					{#if data.result.page < data.result.pages}
						<a href={pageHref(data.filters, data.result.page + 1)} rel="next">Next</a>
					{/if}
				</nav>
			{/if}
		{/if}
	{/if}

	<p class="note">
		Source:
		<a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/data.html" rel="noreferrer"
			>NYU Stern (Damodaran) data</a
		>, file built on {data.generated}. The industry shown is the one NYU assigns, not one derived here.
	</p>
</main>

<style>
	.src {
		margin-left: var(--space-1);
		color: var(--text-secondary);
		font-size: var(--text-xs);
	}
	main {
		max-width: 64rem;
		padding: 0 0 var(--space-12);
	}
	form {
		display: flex;
		gap: var(--space-2) var(--space-4);
		align-items: center;
		flex-wrap: wrap;
		margin: var(--space-4) 0;
		padding: var(--space-3) var(--space-4);
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	select,
	input[type='search'] {
		max-width: 100%;
	}
	table {
		width: 100%;
		font-size: var(--text-sm);
		background: var(--surface-card);
	}
	.note {
		color: var(--text-secondary);
	}
	.pager {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-4) 0;
	}
	.pager a {
		padding: 5px 14px;
		font-weight: var(--weight-semibold);
		text-decoration: none;
		background: var(--white);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
	}
	.pager a:hover {
		background: var(--blue-05);
		border-color: var(--color-primary);
	}
</style>
