<script lang="ts">
	let {
		label,
		items
	}: {
		label: string;
		/** `disabled`, when set, is the reason the item cannot be used: it is shown greyed out, not as a link. */
		items: readonly {
			readonly href: string;
			readonly label: string;
			readonly current: boolean;
			readonly disabled?: string;
		}[];
	} = $props();
</script>

<nav class="side" aria-label={label}>
	<ul>
		{#each items as item (item.href)}
			<li>
				{#if item.disabled === undefined}
					<a href={item.href} aria-current={item.current ? 'page' : undefined}>{item.label}</a>
				{:else}
					<span
						class="disabled"
						aria-disabled="true"
						aria-current={item.current ? 'page' : undefined}
						title={item.disabled}
						>{item.label}<span class="sr-only">: {item.disabled}</span></span
					>
				{/if}
			</li>
		{/each}
	</ul>
</nav>

<style>
	.side {
		padding: var(--space-2) 0;
		background: var(--surface-card);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-md);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	a,
	.disabled {
		display: block;
		padding: 6px 14px;
		color: inherit;
		text-decoration: none;
		border-left: 3px solid transparent;
	}
	a:hover {
		background: var(--surface-hover);
	}
	.disabled {
		color: var(--text-disabled);
		cursor: not-allowed;
	}
	a[aria-current='page'],
	.disabled[aria-current='page'] {
		font-weight: var(--weight-semibold);
		color: var(--blue-80);
		background: var(--blue-05);
		border-left-color: var(--color-primary);
	}
	.disabled[aria-current='page'] {
		color: var(--text-disabled);
	}
</style>
