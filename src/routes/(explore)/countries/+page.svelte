<script lang="ts">
	import type { PageProps } from './$types';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import MacroTable from '#lib/components/MacroTable.svelte';
	import ShareBars from '#lib/components/ShareBars.svelte';
	import SelectionBar from '#lib/components/SelectionBar.svelte';
	import SizeSelector from '#lib/components/SizeSelector.svelte';
	import Treemap from '#lib/components/Treemap.svelte';
	import BandNav from '#lib/components/BandNav.svelte';
	import { macroYearRange } from '#lib/macro';
	import { plural } from '#lib/plural';
	import { formatCount, formatPercent, formatUsd, formatUsdCompact, USD_COMPACT_NOTE } from '#lib/size/size';
	import { MORE_ID } from '#lib/size/bands';
	import { sizeHref, toggle } from '#lib/size/nav';
	import { STALE_YEARS } from '#lib/size/view';

	let { data }: PageProps = $props();

	const view = $derived(data.view);
	const gdp = $derived(view.measureLabel === 'GDP');
	const measureTitle = $derived(gdp ? 'GDP' : 'number of companies');
	const format = $derived(gdp ? formatUsd : formatCount);
	const band = $derived(view.banded.band);
	// the same view zoomed to another band of the ranking: the one link anonymous visitors get too
	const bandHref = (index: number) => sizeHref('/countries', { ...data.nav, band: index });
	// Tiles link to a narrower view only for logged-in visitors; the grey "more" tile zooms in for everyone.
	const tiles = $derived(
		view.banded.tiles.map((t) =>
			t.id === MORE_ID
				? { ...t, href: bandHref(band.index + 1) }
				: data.interactive
					? { ...t, href: sizeHref('/countries', { ...data.nav, countries: toggle(data.nav.countries, t.id) }) }
					: t
		)
	);
	const chips = $derived([
		...data.nav.countries.map((c) => ({
			label: c,
			href: sizeHref('/countries', { ...data.nav, countries: toggle(data.nav.countries, c) })
		})),
		// an industry filter changes the counts and so the bands: back to the largest band
		...data.nav.industries.map((i) => ({
			label: i,
			href: sizeHref('/countries', { ...data.nav, industries: toggle(data.nav.industries, i), band: 1 })
		}))
	]);
	const clearHref = $derived(sizeHref('/countries', { ...data.nav, countries: [], industries: [], band: 1 }));
	// what the selected countries add up to, so the reader knows what the bars and the industries map below describe
	const summary = $derived.by(() => {
		if (data.nav.countries.length === 0 || view.shares.items.length === 0) return null;
		const value = view.shares.items.reduce((s, i) => s + i.value, 0);
		const percent = view.shares.items.reduce((s, i) => s + i.percent, 0);
		return { value, percent };
	});
	const macroYears = $derived(macroYearRange(data.macro));
	const breakdown = $derived(
		view.breakdown?.map((t) =>
			data.interactive
				? {
						...t,
						href: sizeHref('/countries', { ...data.nav, industries: toggle(data.nav.industries, t.id), band: 1 })
					}
				: t
		) ?? null
	);
</script>

<svelte:head>
	<title>Countries – Size versus global</title>
	<meta
		name="description"
		content="How large each country is as a share of the global total: listed companies and GDP."
	/>
</svelte:head>

<main>
	<h1>Countries</h1>
	<p class="note">
		Each country's share of the global total, by <strong>{measureTitle}</strong>.
	</p>

	<details class="explain">
		<summary>What does this measure mean?</summary>
		<p>
			The number of companies is the count of companies in the NYU Stern list, so a country with many small listings
			looks large. GDP is the World Bank's latest value per country, in current US$; the year differs per country.
			Percentages are always of the global total (all companies in the list, or world GDP), with "rest of world" as the
			remainder.
		</p>
	</details>

	{#if data.interactive}
		<SizeSelector
			action="/countries"
			nav={data.nav}
			countries={data.countries}
			industries={gdp ? [] : data.industries}
			showMeasure
		/>
	{:else}
		<LoginPrompt from="/countries">to choose countries, industries and the measure.</LoginPrompt>
	{/if}

	{#if data.interactive}<SelectionBar {chips} {clearHref} />{/if}

	<h2>
		{band.count > 1 ? `Countries ranked ${band.first} to ${band.last}` : 'All countries'} by {measureTitle}
	</h2>
	<p class="note coverage">
		Area shows {measureTitle}.
		{#if gdp}
			Percentages are of world GDP ({formatUsd(view.total)}, World Bank); the {view.coverage.count} countries shown add up
			to {formatPercent(view.coverage.percent)} of it, the rest is countries with no companies in the NYU list. {USD_COMPACT_NOTE}
		{:else}
			Percentages are of all {formatCount(view.total)} companies in the NYU Stern list, in {view.coverage.count} countries.
		{/if}
	</p>
	<div class="map-bar">
		<ul class="legend" role="list" aria-label="Regions">
			{#each view.legend as l (l.region)}
				<li>
					<span class="swatch" aria-hidden="true" style="background: {l.fill}"></span>{l.region}
					<span class="value">{gdp ? formatUsdCompact(l.value) : formatCount(l.value)}</span>
				</li>
			{/each}
		</ul>
		<BandNav {band} total={view.tiles.length} noun="countries" href={bandHref} />
	</div>
	<Treemap
		height={300}
		tileShare
		caption={false}
		items={tiles}
		all={view.tiles}
		selected={data.nav.countries}
		{format}
		tileFormat={gdp ? formatUsdCompact : format}
		measureLabel={view.measureLabel}
		total={view.total}
	/>

	{#if summary}
		<p class="summary">
			{data.nav.countries.join(' + ')}: {format(summary.value)}
			{view.measureLabel}, {formatPercent(summary.percent)} of the global total{data.nav.industries.length > 0 && !gdp
				? `, counting only ${data.nav.industries.join(' and ')}`
				: ''}.
			{#if breakdown}The industries of these countries are shown further down.{/if}
		</p>
	{/if}

	{#if view.stale.length > 0}
		<p class="note">
			A year after a name is the year of its latest World Bank value, shown when it is {STALE_YEARS} or more years older than
			the newest: {view.stale.map((s) => `${s.country} ${String(s.year)}`).join(', ')}.
		</p>
	{/if}

	<h2>
		{data.nav.countries.length > 0 ? 'Selected countries' : `Largest ${String(view.shares.items.length)} countries`} versus
		global
	</h2>
	<ShareBars shares={view.shares} {format} measureLabel={view.measureLabel} />

	{#if data.macro.length > 0}
		<h2>Inflation and real growth</h2>
		<p class="note">
			Annual rates in percent. The average smooths out single years, such as the 2022 inflation spike, and is a sanity
			check for the long-term growth in a valuation: real growth plus inflation is roughly the nominal growth of the
			economy.
		</p>
		<MacroTable rows={data.macro} />
		<p class="note">
			Source: World Bank, inflation (consumer prices, FP.CPI.TOTL.ZG) and GDP growth (constant prices,
			NY.GDP.MKTP.KD.ZG){macroYears ? `, ${macroYears[0]} to ${macroYears[1]}` : ''}, CC BY 4.0.
		</p>
	{/if}

	{#if view.cross}
		<p role="status">
			{formatCount(view.cross.count)}
			{plural(view.cross.count, 'company', 'companies')} in {data.nav.countries[0]} and {data.nav.industries[0]}:
			{formatPercent(view.cross.percentOfGlobal)} of all companies,
			{formatPercent(view.cross.percentOfCountry)} of {data.nav.countries[0]},
			{formatPercent(view.cross.percentOfIndustry)} of {data.nav.industries[0]}.
			<a href={view.cross.href}>List the companies</a>
		</p>
	{/if}

	{#if breakdown}
		<h2>Industries in the selected countries</h2>
		<Treemap
			items={breakdown}
			selected={data.nav.industries}
			format={formatCount}
			measureLabel="companies"
			total={view.breakdownTotal}
		/>
	{/if}

	<p class="note">
		Companies: <a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/data.html" rel="noreferrer"
			>NYU Stern (Damodaran) data</a
		>, file built on {data.generated}.
		{#if view.gdpNote}{view.gdpNote}{:else}GDP ({data.interactive
				? 'choose the measure above'
				: 'switch the measure after logging in'}): World Bank, current US$, CC BY 4.0.{/if}
	</p>
</main>

<style>
	main {
		max-width: 64rem;
		margin: 0 auto;
		padding: 0 var(--space-4) var(--space-12);
	}
	h2 {
		margin-top: var(--space-8);
		font-size: var(--text-lg);
	}
	.note {
		color: var(--text-secondary);
	}
	.explain {
		margin: var(--space-2) 0;
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	.explain summary {
		cursor: pointer;
	}
	.coverage {
		font-size: var(--text-sm);
		margin-bottom: var(--space-2);
	}
	.map-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
	}
	.legend {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		margin: var(--space-2) 0;
		padding: 0;
		font-size: var(--text-sm);
	}
	.legend .value {
		color: var(--text-secondary);
	}
	.swatch {
		display: inline-block;
		width: 0.8rem;
		height: 0.8rem;
		margin-right: var(--space-1);
		border: 1px solid var(--border-strong);
		border-radius: 2px;
		vertical-align: middle;
	}
	.summary {
		margin: var(--space-4) 0 0;
		font-weight: var(--weight-medium, 500);
	}
</style>
