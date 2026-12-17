<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import { page } from '$app/state';
	import { MAX_SELECTION, MULTIPLES, REGIONS, type Role } from '#lib/catalog';
	import { LOW_FIRMS_THRESHOLD, PALETTE } from '#lib/chart';
	import CheckGroup from '#lib/components/CheckGroup.svelte';
	import DisplaySwitch from '#lib/components/DisplaySwitch.svelte';
	import IndustryPicker from '#lib/components/IndustryPicker.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import PanelGrid from '#lib/components/PanelGrid.svelte';
	import SelectionChips from '#lib/components/SelectionChips.svelte';
	import { DISPLAY_PARAM, applyRole } from '#lib/params';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const selection = $derived(data.view.selection);
	const layout = $derived(data.view.layout);
	const display = $derived(data.display);

	const labelsOf = (ids: readonly string[], catalog: readonly { id: string; label: string }[]): string[] =>
		ids.map((id) => catalog.find((c) => c.id === id)?.label ?? id);
	const chips = $derived([
		{ label: 'Multiples', items: labelsOf(selection.multiples, MULTIPLES) },
		{ label: 'Regions', items: labelsOf(selection.regions, REGIONS) },
		{ label: 'Industries', items: selection.industries }
	]);

	const roles: { id: Role; label: string }[] = [
		{ id: 'multiples', label: 'Multiples' },
		{ id: 'regions', label: 'Regions' },
		{ id: 'industries', label: 'Industries' }
	];
	const layoutControls = [
		{ name: 'p', label: 'Panels', key: 'panels' },
		{ name: 'x', label: 'X axis', key: 'x' },
		{ name: 'c', label: 'Colour', key: 'color' }
	] as const;

	const ready = $derived(
		selection.multiples.length > 0 && selection.regions.length > 0 && selection.industries.length > 0
	);
	const bars = $derived(data.model?.panels.flatMap((p) => p.bars.flat()) ?? []);
	const hasLowFirms = $derived(bars.some((b) => b.firms !== null && b.firms < LOW_FIRMS_THRESHOLD));
	const errors = $derived([...new Set(bars.map((b) => b.error).filter((e): e is string => !!e))]);
	const updatedLabel = $derived(
		data.updated ? new Date(data.updated).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' }) : null
	);

	function onchange(event: Event & { currentTarget: HTMLFormElement }) {
		const form = event.currentTarget;
		const target = event.target;
		if (target instanceof HTMLElement && target.dataset.nosubmit !== undefined) return;

		const control =
			target instanceof HTMLSelectElement ? layoutControls.find((c) => c.name === target.name) : undefined;
		if (target instanceof HTMLSelectElement && control) {
			const next = applyRole(layout, control.key, target.value as Role);
			for (const c of layoutControls) {
				(form.elements.namedItem(c.name) as HTMLSelectElement).value = next[c.key];
			}
		}
		form.requestSubmit();
	}
</script>

<svelte:head>
	<title>Valuation multiples – Fetch valuation multiples</title>
	<meta name="description" content="Compare NYU Stern industry valuation multiples across regions." />
</svelte:head>

<main class="grid-page">
	<h1>Valuation multiples</h1>
	<p class="source">
		Source:
		<a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/data.html" rel="noreferrer"
			>NYU Stern</a
		>{#if updatedLabel}
			, data updated {updatedLabel}
		{/if}.
	</p>

	{#if data.interactive}
		<form method="GET" data-sveltekit-replacestate data-sveltekit-keepfocus data-sveltekit-noscroll {onchange}>
			<div class="controls grid">
				<div class="span-4 span-m-8 span-l-5 span-xl-6">
					<IndustryPicker industries={data.industries} selected={selection.industries} max={MAX_SELECTION} />
				</div>
				<div class="span-4 span-m-4 span-l-4 span-xl-5">
					<CheckGroup legend="Regions" name="r" options={REGIONS} selected={selection.regions} max={MAX_SELECTION} />
				</div>
				<div class="span-4 span-m-4 span-l-3 span-xl-5">
					<CheckGroup
						legend="Multiples"
						name="m"
						options={MULTIPLES}
						selected={selection.multiples}
						max={MAX_SELECTION}
					/>
				</div>
			</div>

			<details class="pivot">
				<summary>Chart options</summary>
				<div class="pivot-controls">
					{#each layoutControls as control (control.name)}
						<label>
							{control.label}
							<select name={control.name}>
								{#each roles as role (role.id)}
									<option value={role.id} selected={layout[control.key] === role.id}>{role.label}</option>
								{/each}
							</select>
						</label>
					{/each}
				</div>
			</details>

			{#if display === 'table'}
				<input type="hidden" name={DISPLAY_PARAM} value="table" />
			{/if}
			<noscript><button type="submit">Update</button></noscript>
		</form>
	{:else}
		<LoginPrompt from="/">to change the selection and the chart options.</LoginPrompt>
	{/if}

	{#if data.loadError}
		<Callout variant="negative">
			{data.loadError}
			<a href={data.interactive ? `${page.url.pathname}${page.url.search}` : '/'} data-sveltekit-reload>Try again</a>
		</Callout>
	{:else if !ready}
		<Callout variant="info">Pick at least one multiple, region and industry.</Callout>
	{:else if data.model}
		<div class="toolbar">
			<SelectionChips groups={chips} />
			<DisplaySwitch {display} search={page.url.search} />
		</div>

		{#if display === 'chart'}
			<ul class="legend" aria-label="Legend">
				{#each data.model.series as name, i (name)}
					<li><span class="swatch" style:background={PALETTE[i]}></span>{name}</li>
				{/each}
			</ul>
		{/if}

		<p class="peers">
			Companies in
			{#each selection.industries as name, i (name)}
				{i > 0 ? ', ' : ''}{#if data.interactive}
					<a href={`/companies?industry=${encodeURIComponent(name)}`}>{name}</a>
				{:else}
					{name}
				{/if}
			{/each}
		</p>

		<PanelGrid panels={data.model.panels} colors={PALETTE} {display} />

		{#if hasLowFirms}
			<p class="footnote">
				{display === 'table' ? 'Values marked * are' : 'Hatched bars are'} based on fewer than
				{LOW_FIRMS_THRESHOLD} firms.
			</p>
		{/if}
		{#if errors.length > 0}
			<p class="footnote" role="status">Some data is unavailable: {errors.join('; ')}</p>
		{/if}
	{/if}
</main>

<style>
	main {
		padding-bottom: var(--space-12);
	}
	h1 {
		margin-bottom: var(--space-1);
	}
	.source {
		margin-top: 0;
		color: var(--text-secondary);
	}
	.controls {
		align-items: start;
	}
	.pivot {
		margin: var(--space-4) 0;
		padding: var(--space-2) var(--space-4);
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	.pivot-controls {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-4);
		padding-top: var(--space-2);
	}
	.pivot label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 var(--space-4);
	}
	.peers {
		margin: 0 0 var(--space-3);
		font-size: var(--text-sm);
		color: var(--text-secondary);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-5);
		list-style: none;
		padding: 0;
		font-size: var(--text-sm);
	}
	.swatch {
		display: inline-block;
		width: 0.9rem;
		height: 0.9rem;
		margin-right: 0.4rem;
		vertical-align: -0.1rem;
		border-radius: var(--radius-xs);
	}
	.footnote {
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
</style>
