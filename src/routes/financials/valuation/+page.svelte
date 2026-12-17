<!-- src/routes/financials/valuation/+page.svelte -->
<script lang="ts">
	import { MAX_SET_NAME, regionLabel } from '#lib/valuation/country-set';
	import { plural } from '#lib/plural';
	import ClientMenu from '#lib/components/ClientMenu.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import { page } from '$app/state';
	import { MAX_SELECTION, MULTIPLES, REGIONS } from '#lib/catalog';
	import BandOverrides from '#lib/components/BandOverrides.svelte';
	import CaseBar from '#lib/components/CaseBar.svelte';
	import CaseSection from '#lib/components/CaseSection.svelte';
	import SideLayout from '#lib/components/SideLayout.svelte';
	import SideMenu from '#lib/components/SideMenu.svelte';
	import { companyHeading } from '#lib/company-heading';
	import { companyMenu } from '#lib/company-menu';
	import CompanyFigures from '#lib/components/CompanyFigures.svelte';
	import FootballField from '#lib/components/FootballField.svelte';
	import InsightPanel from '#lib/components/InsightPanel.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import MultiplesTable from '#lib/components/MultiplesTable.svelte';
	import PeerPicker from '#lib/components/PeerPicker.svelte';
	import PeerScreen from '#lib/components/PeerScreen.svelte';
	import ValuationTable from '#lib/components/ValuationTable.svelte';
	import { fieldModel } from '#lib/football-field';
	import { sourceLabel } from '#lib/source';
	import { clientPageHref, kvkOf, loadClient, onValuationPage, storeClient } from '#lib/client/session';
	import { encodeCompany } from '#lib/valuation/company';
	import { MAX_PEERS, VALUATION_PATH, caseFileHref, kvkAction, uploadAction, valuationHref } from '#lib/valuation/nav';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const view = $derived(data.view);
	const nav = $derived(data.nav);
	// the heading names the company with its exchange and ticker; the tab title keeps the ticker (or name) short
	const heading = $derived(
		view.state === 'ready' && view.identity
			? `${companyHeading(view.symbol, view.identity)} valuation`
			: nav.case
				? `${nav.case.name} valuation (case)`
				: 'Valuation versus peers'
	);
	const title = $derived(
		view.state === 'ready' && view.identity
			? `${view.symbol || view.identity.name} valuation`
			: 'Valuation versus peers'
	);
	const field = $derived(view.state === 'ready' && view.result ? fieldModel(view.result) : null);
	const uploadActionHref = $derived(uploadAction(nav));
	const clearHref = $derived(valuationHref({ ...nav, company: null }));
	// the sector row is always Damodaran's published figure for the region, also when a custom country set is picked
	const sectorLabel = $derived(nav.industry ? `${nav.industry}, ${regionLabel(nav.region)} (Damodaran)` : null);
	const set = $derived(data.countrySet);
	const regionOnlyHref = $derived(valuationHref({ ...nav, countries: [], setName: '' }));
	const kvkActionHref = $derived(kvkAction(nav));
	const leaveCaseHref = $derived(valuationHref({ ...nav, case: null, sbi: null, why: '' }));
	const useSector = (industry: string): string => valuationHref({ ...nav, industry, why: '' });

	// The open client (session.ts): this page updates it when it shows the same case, and links back to it.
	// Browser only (an $effect never runs on the server); a locked page changes nothing.
	let backToClient = $state<string | null>(null);
	$effect(() => {
		const caseKvk = nav.case?.kvk ?? null;
		const stored = loadClient();
		if (
			!data.mayUseClient ||
			view.state === 'locked' ||
			caseKvk === null ||
			stored === null ||
			kvkOf(stored) !== caseKvk
		) {
			backToClient = null;
			return;
		}
		// an empty industry list means it could not be loaded, so an industry the page dropped stays in the client
		const next = onValuationPage(stored, valuationHref(nav).split('?')[1] ?? '', data.industries.length > 0);
		if (next !== null) storeClient(next);
		backToClient = clientPageHref(next ?? stored);
	});
</script>

<svelte:head>
	<title>{title} – Fetch valuation multiples</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<SideLayout>
	{#snippet menu()}
		<ClientMenu mayUseClient={data.mayUseClient} pathname={page.url.pathname} />
		<SideMenu
			label="Company"
			items={companyMenu({ symbol: nav.company ? '' : nav.symbol, current: 'valuation', source: nav.source })}
		/>
	{/snippet}
	<main>
		<h1>{heading}</h1>
		<p class="note">
			Values a company with multiples from peers you pick and from its Damodaran sector. Enter a ticker such as AAPL, or
			ABN.AS for a listing outside the US, or upload the figures of a private company.
		</p>

		{#if view.state === 'locked'}
			{#if data.configured && data.denied}
				<Callout variant="critical">Your account does not have access to this page. Ask an administrator.</Callout>
			{:else if data.configured}
				<LoginPrompt from={page.url.pathname + page.url.search}>to value a company.</LoginPrompt>
			{:else}
				<Callout variant="negative">This page is not configured on this deployment.</Callout>
			{/if}
		{:else if view.state === 'unconfigured'}
			<Callout variant="negative">The FMP key is not configured on this deployment.</Callout>
		{:else}
			{#if nav.case && data.caseView}
				<CaseBar
					extract={nav.case}
					view={data.caseView}
					industry={nav.industry}
					countrySet={set?.label ?? null}
					leaveHref={leaveCaseHref}
				/>
				{#if backToClient}
					<p class="client-link"><a href={backToClient}>Back to the client</a></p>
				{/if}
			{/if}
			<form method="GET" class="controls">
				{#if nav.source}
					<input type="hidden" name="source" value={nav.source} />
				{/if}
				<div class="row">
					{#if nav.company}
						<input type="hidden" name="co" value={encodeCompany(nav.company)} />
						<span class="private"
							>Company: <strong>{nav.company.name}</strong> (uploaded) ·
							<a href={clearHref}>Use a ticker instead</a></span
						>
					{:else}
						<label for="symbol">Ticker</label>
						<input
							id="symbol"
							name="symbol"
							value={nav.symbol}
							placeholder="AAPL or ABN.AS"
							maxlength="15"
							autocomplete="off"
						/>
					{/if}
					<label for="region">Damodaran region</label>
					<select id="region" name="region">
						{#each REGIONS as r (r.id)}
							<option value={r.id} selected={r.id === nav.region}>{r.label}</option>
						{/each}
					</select>
					<label for="industry">Sector</label>
					<select id="industry" name="industry">
						<option value="">None</option>
						{#each data.industries as name (name)}
							<option value={name} selected={name === nav.industry}>{name}</option>
						{/each}
					</select>
				</div>
				{#if nav.case && data.caseView}
					<CaseSection
						extract={nav.case}
						view={data.caseView}
						industry={nav.industry}
						why={nav.why}
						useHref={useSector}
						caseFileHref={caseFileHref(nav)}
					/>
				{/if}
				<details id="country-set" class="custom-set" open={nav.countries.length > 0}>
					<summary>
						Custom countries{nav.countries.length > 0 ? ` (${String(nav.countries.length)})` : ''}
						<span class="count">instead of the region, for example where the company has branches</span>
					</summary>
					<div class="row">
						<label for="cs">Countries</label>
						<select id="cs" name="cs" multiple size="6">
							{#each data.countries as c (c)}
								<option value={c} selected={nav.countries.includes(c)}>{c}</option>
							{/each}
						</select>
						<label for="csname">Name</label>
						<input
							id="csname"
							name="csname"
							value={nav.setName}
							placeholder="e.g. Branch countries"
							maxlength={MAX_SET_NAME}
						/>
						{#if nav.countries.length > 0}
							<a href={regionOnlyHref}>Use the region instead</a>
						{/if}
					</div>
				</details>
				<fieldset class="multiples">
					<legend>Multiples <span class="count">{nav.multiples.length} of {MAX_SELECTION}</span></legend>
					<input type="hidden" name="m" value="" />
					{#each MULTIPLES as m (m.id)}
						{@const checked = nav.multiples.includes(m.id)}
						<label
							><input
								type="checkbox"
								name="m"
								value={m.id}
								{checked}
								disabled={!checked && nav.multiples.length >= MAX_SELECTION}
							/>
							{m.label}</label
						>
					{/each}
				</fieldset>
				{#if view.state === 'ready'}
					<PeerPicker picked={view.peers} suggestions={view.suggestions} max={MAX_PEERS} />
				{:else}
					{#each nav.peers as p (p)}
						<input type="hidden" name="peer" value={p} />
					{/each}
				{/if}
				{#if view.state === 'ready' && view.result}
					<BandOverrides benchmarks={view.result.benchmarks} overrides={nav.overrides} />
				{:else}
					{#each Object.entries(nav.overrides) as [id, band] (id)}
						<input type="hidden" name="lo.{id}" value={band.low} />
						<input type="hidden" name="hi.{id}" value={band.high} />
					{/each}
				{/if}
				<button type="submit">Update</button>
			</form>

			<form method="POST" action={uploadActionHref} enctype="multipart/form-data" class="upload">
				<label for="file">Private company</label>
				<input id="file" name="file" type="file" accept=".xlsx,.xls,.ods,.csv" required />
				<button type="submit">Upload figures</button>
				<a href="{VALUATION_PATH}/template">Download the template</a>
				<span class="hint"
					>The file is read once and not stored; its figures are kept in the page address, and while a client is open
					also in this tab's storage.</span
				>
			</form>
			<form method="POST" action={kvkActionHref} enctype="multipart/form-data" class="upload">
				<label for="kvk-file">KvK extract</label>
				<input id="kvk-file" name="file" type="file" accept=".pdf,application/pdf" required />
				<button type="submit">{nav.case ? 'Start a new case' : 'Start a case'}</button>
				<span class="hint"
					>Read once and not stored. Only the company name, KvK number and SBI codes are kept, in the page address (and
					in this tab's storage while a client is open); names of owners and directors are not read.</span
				>
			</form>
			{#if form?.message}
				<Callout variant="negative">{form.message}</Callout>
			{/if}

			{#if view.state === 'invalid'}
				<Callout variant="negative">
					That is not a valid ticker. Use letters, digits, dots and dashes, for example BRK-B.
				</Callout>
			{:else if view.state === 'idle' && !nav.case}
				<p>Enter a ticker to start, upload a private company's figures, or start a case from a KvK extract.</p>
			{:else if view.state === 'idle'}
				<p class="meta">Upload the company's figures above to value it against the sector and peers.</p>
				{@render setAndScreen('The company')}
			{:else}
				<p class="meta">
					{#if view.source === 'manual'}
						Company figures from your upload.
					{:else}
						Source for {view.symbol}: {sourceLabel(view.source)}.
					{/if}
					Peers with a dot in the ticker come from Yahoo Finance.
				</p>
				{@render setAndScreen(view.symbol || 'The company')}
				{#if view.sectorMessage}
					<Callout variant="negative">{view.sectorMessage}</Callout>
				{/if}
				{#if view.message}
					<Callout variant="negative">{view.message}</Callout>
				{/if}
				{#if view.company}
					<CompanyFigures figures={view.company} />
				{/if}
				{#if view.insight}
					<InsightPanel insight={view.insight} symbol={view.symbol} />
				{/if}
				{#if view.result}
					{#if view.peers.length > 0 || sectorLabel}
						<MultiplesTable peers={view.peers} benchmarks={view.result.benchmarks} {sectorLabel} />
					{/if}
					{#if field}
						<FootballField model={field} />
					{/if}
					<ValuationTable result={view.result} />
				{/if}
			{/if}
		{/if}
	</main>
</SideLayout>

{#snippet setAndScreen(who: string)}
	{#if set}
		<p class="country-set">
			<strong>Country set:</strong>
			{set.label}{set.custom ? ` (${set.countries.join(', ')})` : ''}.
			{#if set.company}
				{who} is in {set.company.country}, Damodaran region {regionLabel(set.company.region)}.
			{/if}
			{#if nav.industry}
				{nav.industry}: {set.counts.inSet.toLocaleString('en')}
				{plural(set.counts.inSet, 'company', 'companies')} in this set{set.custom
					? `, ${set.counts.inRegion.toLocaleString('en')} in ${regionLabel(nav.region)}`
					: ''}.
			{:else}
				{set.counts.inSet.toLocaleString('en')}
				{plural(set.counts.inSet, 'company', 'companies')} in this set.
			{/if}
		</p>
		{#if set.custom}
			<p class="meta">
				Damodaran publishes multiples per region only, so the sector row stays Damodaran's published
				{regionLabel(nav.region)} figure. The custom set is counted, not turned into a multiple.
			</p>
		{/if}
	{/if}
	{#if set && data.peerScreen}
		<PeerScreen screen={data.peerScreen} setLabel={set.label} />
	{/if}
{/snippet}

<style>
	main {
		min-width: 0;
		padding: 0 0 var(--space-12);
	}
	.note,
	.count,
	.meta {
		color: var(--text-secondary);
	}
	.meta {
		font-size: var(--text-sm);
	}
	.custom-set {
		margin: var(--space-3) 0;
	}
	.custom-set summary {
		cursor: pointer;
	}
	.custom-set select {
		min-width: 14rem;
	}
	.country-set {
		margin: var(--space-2) 0;
	}
	.controls {
		margin: var(--space-4) 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.row select {
		max-width: 20rem;
	}
	.upload {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		margin: var(--space-3) 0;
		padding: var(--space-3) var(--space-4);
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	.hint {
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	.multiples {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-4);
		margin: var(--space-3) 0;
		padding: var(--space-3) var(--space-4);
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	.multiples legend {
		width: 100%;
	}
</style>
