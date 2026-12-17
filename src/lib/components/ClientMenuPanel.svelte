<script lang="ts">
	import type { ClientMenuView } from '#lib/client/menu';
	import SideMenu from './SideMenu.svelte';

	/** The open client's name, "Not saved yet" when it has unsaved changes, and its three pages. */
	let { view }: { view: ClientMenuView } = $props();
</script>

<section class="client-menu">
	<p class="heading">{view.heading}</p>
	{#if view.unsaved}
		<p class="unsaved">Not saved yet</p>
	{/if}
	<SideMenu label="Client" items={view.items} />
</section>

<style>
	.client-menu {
		margin-bottom: var(--space-4);
	}
	.heading {
		margin: 0 0 var(--space-1);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.unsaved {
		margin: 0 0 var(--space-2);
		font-size: var(--text-sm);
		color: var(--text-secondary);
	}
</style>
