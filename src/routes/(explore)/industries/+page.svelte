<script lang="ts">
	import type { PageProps } from './$types';
	import BandNav from '#lib/components/BandNav.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import SelectionBar from '#lib/components/SelectionBar.svelte';
	import ShareBars from '#lib/components/ShareBars.svelte';
	import SizeSelector from '#lib/components/SizeSelector.svelte';
	import Treemap from '#lib/components/Treemap.svelte';
	import { plural } from '#lib/plural';
	import { formatCount, formatPercent } from '#lib/size/size';
	import { MORE_FILL, MORE_ID } from '#lib/size/bands';
	import { sizeHref, toggle } from '#lib/size/nav';
	import {
		clientName,
		loadClient,
		storeClient,
		useIndustry,
		valuationPageHref,
		type StoredClient
	} from '#lib/client/session';

	let { data }: PageProps = $props();

	const view = $derived(data.view);
	const band = $derived(view.banded.band);
	// the same view zoomed to another band of the ranking: the one link anonymous visitors get too
	const bandHref = (index: number) => sizeHref('/industries', { ...data.nav, band: index });
	// Tiles and legend link to a narrower view only for logged-in visitors; the grey "more" tile zooms in for everyone.
	const tiles = $derived(
		view.banded.tiles.map((t) =>
			t.id === MORE_ID
				? { ...t, href: bandHref(band.index + 1) }
				: data.interactive
					? { ...t, href: sizeHref('/industries', { ...data.nav, industries: toggle(data.nav.industries, t.id) }) }
					: t
		)
	);
	// a country or sector filter changes the counts and so the bands: those links go back to the largest band
	const breakdown = $derived(
		view.breakdown?.map((t) =>
			data.interactive
				? {
						...t,
						href: sizeHref('/industries', { ...data.nav, countries: toggle(data.nav.countries, t.id), band: 1 })
					}
				: t
		) ?? null
	);
	const sectorHref = (sector: string) =>
		sizeHref('/industries', { ...data.nav, sectors: toggle(data.nav.sectors, sector), band: 1 });
	// anonymous pages apply no filter, so their view holds every industry and sector
	const industryCount = $derived(data.interactive ? data.industries.length : view.tiles.length);
	const sectorCount = $derived(data.interactive ? data.sectors.length : view.legend.length);
	const groups = $derived([
		...view.legend.map((l) => ({
			id: l.sector,
			label: l.sector,
			fill: l.fill,
			href: data.interactive ? sectorHref(l.sector) : undefined
		})),
		// the block that holds the "more" tile; the tile inside it is the link, so the block is not a second one
		{ id: MORE_ID, label: 'Smaller industries', fill: MORE_FILL, href: undefined }
	]);
	const chips = $derived([
		...data.nav.sectors.map((v) => ({
			label: v,
			href: sizeHref('/industries', { ...data.nav, sectors: toggle(data.nav.sectors, v), band: 1 })
		})),
		...data.nav.industries.map((v) => ({
			label: v,
			href: sizeHref('/industries', { ...data.nav, industries: toggle(data.nav.industries, v) })
		})),
		...data.nav.countries.map((v) => ({
			label: v,
			href: sizeHref('/industries', { ...data.nav, countries: toggle(data.nav.countries, v), band: 1 })
		}))
	]);
	const clearHref = $derived(
		sizeHref('/industries', { ...data.nav, sectors: [], industries: [], countries: [], band: 1 })
	);

	// Use for client (ADR-017): only for a signed-in person who may use the Client page (never on the cached copy) and
	// only in the browser once the tab's stored client is read, with exactly one industry selected
	let useForClient = $state<{
		readonly industry: string;
		readonly name: string;
		readonly href: string;
		readonly next: StoredClient;
	} | null>(null);
	$effect(() => {
		const picked = data.nav.industries.length === 1 ? data.nav.industries[0] : undefined;
		const stored = data.mayUseClient && picked !== undefined ? loadClient() : null;
		const name = stored === null ? null : clientName(stored);
		if (stored === null || name === null || picked === undefined) {
			useForClient = null;
			return;
		}
		const next = useIndustry(stored, picked);
		useForClient = { industry: picked, name, href: valuationPageHref(next), next };
	});
</script>

<svelte:head>
	<title>Industries – Size versus global</title>
	<meta
		name="description"
		content="How large each industry is as a share of all listed companies, coloured by sector."
	/>
</svelte:head>

<main>
	<h1>Industries</h1>
	<p class="note">
		NYU Stern sorts the listed companies into {industryCount} industries, and each industry belongs mostly to one of {sectorCount}
		sectors, for example Banks (Regional) to Financials. Each coloured block below is a sector and the tiles inside it are
		its industries. Area shows the number of companies (there is no value per industry in dollars).
	</p>

	<details class="explain">
		<summary>What does this measure mean?</summary>
		<p>
			The number of companies is the count of companies in the NYU Stern list, so an industry with many small listings
			looks large. Percentages are always of the global total (all companies in the list), with "rest of world" as the
			remainder.
		</p>
	</details>

	{#if data.interactive}
		<SizeSelector
			action="/industries"
			nav={data.nav}
			countries={data.countries}
			industries={data.industries}
			sectors={data.sectors}
		/>
	{:else}
		<LoginPrompt from="/industries">to choose industries, sectors and countries.</LoginPrompt>
	{/if}

	{#if data.interactive}<SelectionBar {chips} {clearHref} />{/if}
	{#if useForClient}
		{@const use = useForClient}
		<p class="use-for-client">
			<a
				href={use.href}
				onclick={() => {
					storeClient(use.next);
				}}>Use {use.industry} for {use.name}</a
			>
		</p>
	{/if}
	{#if data.interactive && data.nav.sectors.length > 0}
		<p class="note">
			Showing only the companies of {data.nav.sectors.join(' and ')}. Slivers of other sectors are companies of {data
				.nav.sectors.length > 1
				? 'these sectors'
				: 'this sector'} whose industry is mainly placed under another sector.
		</p>
	{/if}

	<h2>{band.count > 1 ? `Industries ranked ${band.first} to ${band.last}, by sector` : 'Industries by sector'}</h2>
	<ul class="legend" role="list" aria-label="Sectors">
		{#each view.legend as l (l.sector)}
			<li>
				<span class="swatch" aria-hidden="true" style="background: {l.fill}"></span>
				{#if data.interactive}
					<a href={sectorHref(l.sector)} aria-current={data.nav.sectors.includes(l.sector) ? 'true' : undefined}
						>{l.sector}</a
					>
				{:else}
					{l.sector}
				{/if}
				({formatCount(l.value)})
			</li>
		{/each}
	</ul>
	{#if data.interactive}<p class="note">
			Click a sector, in the legend or on its header, to keep only the companies of that sector.
		</p>{/if}
	<BandNav {band} total={view.tiles.length} noun="industries" href={bandHref} />
	<Treemap
		items={tiles}
		all={view.tiles}
		{groups}
		selected={data.nav.industries}
		format={formatCount}
		measureLabel="companies"
		total={view.total}
	/>
	<p class="note">
		An industry whose companies fall in several sectors is placed under the sector most of them belong to, so a sector
		filter can show fewer companies than the industry's total.
	</p>

	<h2>{data.nav.industries.length > 0 ? 'Selected industries' : 'Largest industries'} versus global</h2>
	<ShareBars shares={view.shares} format={formatCount} measureLabel="companies" />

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
		<h2>Countries of the selected industries</h2>
		<Treemap
			items={breakdown}
			selected={data.nav.countries}
			format={formatCount}
			measureLabel="companies"
			total={view.total}
		/>
	{/if}

	<p class="note">
		Source: <a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/data.html" rel="noreferrer"
			>NYU Stern (Damodaran) data</a
		>, file built on {data.generated}. The industry shown for a company is the one NYU assigns, not one derived here.
	</p>
</main>

<style>
	main {
		max-width: 64rem;
		padding: 0 0 var(--space-12);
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
	.legend {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		margin: var(--space-3) 0;
		padding: 0;
		font-size: var(--text-sm);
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
</style>
