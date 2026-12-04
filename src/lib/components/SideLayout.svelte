<script lang="ts">
	import type { Snippet } from 'svelte';

	// One frame for every page with a vertical menu (Explore, Financials, About), so the menu sits in the same place on
	// all of them. It is the Horizon grid (#108, docs/horizon-tokens.md): the menu spans 2 of 8 columns on M, 2 of 12 on
	// L and 3 of 16 on XL, and sits above the content on a phone (S), where a side menu would leave no room.
	let { menu, children }: { menu: Snippet; children: Snippet } = $props();
</script>

<div class="frame grid-page grid">
	<aside class="span-4 span-m-2 span-l-2 span-xl-3">{@render menu()}</aside>
	<div class="content span-4 span-m-6 span-l-10 span-xl-13">{@render children()}</div>
</div>

<style>
	.frame {
		align-items: start;
		padding-top: var(--space-4);
	}
	/* Sticky only beside the content; stacked on a phone, it would cover the page. 600px is --sapBreakpoint_M_Min. */
	@media (min-width: 600px) {
		aside {
			position: sticky;
			top: var(--space-4);
		}
	}
</style>
