<script lang="ts">
	import DataTable from '#lib/components/DataTable.svelte';
	import { MORE_ID } from '#lib/size/bands';
	import { fit, nest, squarify, wrap, type TreemapItem } from '#lib/size/treemap';
	import { formatPercent, readableOn } from '#lib/size/size';

	let {
		items,
		all = items,
		selected = [],
		format,
		tileFormat = format,
		note = '',
		groups,
		measureLabel,
		total,
		height = 420,
		caption = true
	}: {
		items: TreemapItem[];
		/** Every item, for the data table, when `items` is one band of them; the "more" tile is never listed. */
		all?: readonly TreemapItem[];
		selected?: string[];
		format: (n: number) => string;
		/** A shorter form for the text inside tiles; explain it in `note`. */
		tileFormat?: (n: number) => string;
		/** Added to the caption, for example what a unit suffix means. */
		note?: string;
		/** Blocks that hold the tiles whose `group` matches an id, with a header strip showing the label. */
		groups?: { id: string; label: string; fill: string; href?: string }[];
		measureLabel: string;
		/** The global total the percentages in the table refer to. */
		total: number;
		/** The height of the 720-wide drawing: lower makes a wider map that fits on one screen beside the page header. */
		height?: number;
		/** Show the caption above the map; turn it off when the page already says what area and percentages mean. */
		caption?: boolean;
	} = $props();

	const W = 720;
	const H = $derived(height);
	const HEADER = 18;
	const layout = $derived(
		groups
			? nest(
					items.map((i) => ({ id: i.id, value: i.value, group: i.group ?? '' })),
					W,
					H,
					HEADER,
					2,
					MORE_ID
				)
			: { groups: [], tiles: squarify(items, W, H, MORE_ID) }
	);
	const rects = $derived(layout.tiles);
	const groupById = $derived(new Map((groups ?? []).map((g) => [g.id, g])));
	const groupLabel = (id: string) =>
		id === MORE_ID ? undefined : groupById.get(items.find((i) => i.id === id)?.group ?? '')?.label;
	const byId = $derived(new Map(items.map((i) => [i.id, i])));
	// the real items, largest first: the "more" tile is not one of them
	const sorted = $derived([...items].filter((i) => i.value > 0 && i.id !== MORE_ID).sort((a, b) => b.value - a.value));
	const summary = $derived(
		sorted.length === 0
			? `No ${measureLabel} data for this selection.`
			: `Treemap of ${sorted.length} items by ${measureLabel}. The largest are ` +
					sorted
						.slice(0, 3)
						.map((i) => `${i.label} (${format(i.value)})`)
						.join(', ') +
					'.'
	);
	const percent = (value: number) => formatPercent(total > 0 ? (100 * value) / total : 0);
	// role="img" would hide the links from assistive technology, so linked treemaps are a labelled group instead
	const linked = $derived(items.some((i) => i.href));
	// tiles that select an item, as opposed to the "more" tile, which only zooms
	const selectable = $derived(items.some((i) => i.href && i.id !== MORE_ID));
	const more = $derived(items.find((i) => i.id === MORE_ID));
	// dim the others only when a selected item is drawn: one in another band would dim the whole band
	const dim = $derived(items.some((i) => selected.includes(i.id)));

	// the tile under the pointer, in focus or touched: its full name and share are shown under the map
	let active = $state<string | null>(null);
	const activeItem = $derived(active ? byId.get(active) : undefined);
	const readout = $derived(
		activeItem
			? `${activeItem.label}${groupLabel(activeItem.id) ? ` (${groupLabel(activeItem.id)})` : ''}: ${format(activeItem.value)} ${activeItem.value === 1 && measureLabel === 'companies' ? 'company' : measureLabel} (${percent(activeItem.value)} of global)`
			: (selectable
					? 'Click a tile to select or remove it; hover for its name and share.'
					: 'Hover or tap a tile for its name and share.') + (more ? ` Grey: ${more.label}, click to see them.` : '')
	);
	const LINE = 12;
	const columns = $derived([
		{ label: measureLabel, numeric: true },
		{ label: 'Share of global', numeric: true }
	]);
	const rows = $derived(
		all
			.filter((i) => i.value > 0 && i.id !== MORE_ID)
			.toSorted((a, b) => b.value - a.value)
			.map((item) => ({ key: item.id, label: item.label, cells: [format(item.value), percent(item.value)] }))
	);
</script>

{#snippet tile(r: { id: string; x: number; y: number; w: number; h: number }, item: TreemapItem)}
	{@const room = Math.floor((r.h - 6) / LINE)}
	{@const lines = wrap(item.label, r.w, Math.min(2, room))}
	{@const value =
		lines.length > 0 && room > lines.length ? fit(`${tileFormat(item.value)} · ${percent(item.value)}`, r.w, 5.8) : ''}
	{@const on = selected.includes(r.id)}
	<!-- a <g> root keeps the snippet in the SVG namespace: with <title> in it, Svelte would otherwise build HTML
	elements on client-side navigation, which draw nothing and cannot be clicked -->
	<g>
		<rect
			x={r.x}
			y={r.y}
			width={r.w}
			height={r.h}
			class="cell"
			class:on
			style:fill={item.fill ?? 'var(--chart-fill)'}
			fill-opacity={dim && !on && r.id !== MORE_ID ? 0.45 : 1}
			stroke-width={on ? 3 : 2}
		/>
		{#if r.w > 6 && r.h > 6}
			<rect class="edge" x={r.x + 1.5} y={r.y + 1.5} width={r.w - 3} height={r.h - 3} fill="none" />
		{/if}
		<title
			>{item.label}{groupLabel(item.id) ? ` (${groupLabel(item.id)})` : ''}: {format(item.value)} ({percent(
				item.value
			)})</title
		>
		{#each lines as line, i (i)}
			<text x={r.x + 5} y={r.y + 5 + LINE * (i + 1) - 2} class="label" font-size="11" font-weight="600">{line}</text>
		{/each}
		{#if value}
			<text x={r.x + 5} y={r.y + 5 + LINE * (lines.length + 1) - 2} class="label" font-size="10">{value}</text>
		{/if}
	</g>
{/snippet}

{#snippet block(
	g: { x: number; y: number; w: number; h: number; value: number },
	meta: { label: string; fill: string },
	head: string
)}
	<g>
		<rect class="cell" x={g.x} y={g.y} width={g.w} height={g.h} style:fill={meta.fill} stroke-width="2" />
		<title>{meta.label}: {format(g.value)} ({percent(g.value)})</title>
		{#if head}
			<text x={g.x + 5} y={g.y + 13} style:fill={readableOn(meta.fill)} font-size="11" font-weight="700">{head}</text>
		{/if}
	</g>
{/snippet}

<figure>
	{#if caption}
		<figcaption>Area shows {measureLabel}. Percentages are of the global total.{note ? ` ${note}` : ''}</figcaption>
	{/if}
	<svg viewBox="0 0 {W} {H}" role={linked ? 'group' : 'img'} aria-label={summary}>
		{#each layout.groups as g (g.id)}
			{@const meta = groupById.get(g.id)}
			{#if meta}
				{@const head = fit(`${meta.label} · ${format(g.value)}`, g.w, 6.4) || fit(meta.label, g.w, 6.4)}
				{#if meta.href}
					<a href={meta.href} class="tile" aria-label="{meta.label}: {format(g.value)}"
						>{@render block(g, meta, head)}</a
					>
				{:else}
					<g class="tile">{@render block(g, meta, head)}</g>
				{/if}
			{/if}
		{/each}
		{#each rects as r (r.id)}
			{@const item = byId.get(r.id)}
			{#if !item}
				<!-- every rect comes from an item, so this never renders -->
			{:else if item.href}
				<a
					href={item.href}
					class="tile"
					onmouseover={() => (active = r.id)}
					onpointerdown={() => (active = r.id)}
					onfocus={() => (active = r.id)}>{@render tile(r, item)}</a
				>
			{:else}
				<!-- svelte-ignore a11y_no_static_element_interactions, a11y_mouse_events_have_key_events -->
				<g class="tile" onmouseover={() => (active = r.id)} onpointerdown={() => (active = r.id)}
					>{@render tile(r, item)}</g
				>
			{/if}
		{/each}
	</svg>
	<p class="readout">{readout}</p>
	<details>
		<summary>Show data</summary>
		<DataTable rowHeader="Name" {columns} {rows} />
	</details>
</figure>

<style>
	figure {
		margin: var(--space-4) 0;
	}
	svg {
		width: 100%;
		height: auto;
		display: block;
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	/* Structural colours read tokens, so they can follow a theme; the data fills (size.ts) stay fixed colours. */
	.cell {
		stroke: var(--chart-tile-border);
	}
	.cell.on {
		stroke: var(--chart-label);
	}
	.label {
		fill: var(--chart-label);
	}
	.edge {
		stroke: var(--chart-label);
		stroke-opacity: 0.25;
		stroke-width: 1;
		pointer-events: none;
	}
	.tile:hover .edge {
		stroke-opacity: 0.8;
		stroke-width: 2;
	}
	.tile:focus-visible {
		outline: none;
	}
	.tile:focus-visible .edge {
		stroke: var(--border-focus);
		stroke-opacity: 1;
		stroke-width: 3;
	}
	text {
		pointer-events: none;
	}
	.readout {
		margin: var(--space-2) 0;
		min-height: 1.5em;
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	figcaption {
		margin-bottom: var(--space-2);
		color: var(--text-secondary);
		font-size: var(--text-sm);
	}
	details {
		margin: var(--space-2) 0;
	}
</style>
