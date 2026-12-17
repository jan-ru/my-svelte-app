<script lang="ts">
	// How the classification standards relate (#132): the chain from SBI 2025 to a Damodaran industry, one box per
	// standard and the hop to the next between them. Static HTML, so it reads in order without JavaScript and to a
	// screen reader; the boxes wrap on a narrow screen. The searchable standards are marked.
	import { CHAIN } from '#lib/crosswalk';

	const SEARCHABLE: ReadonlySet<string> = new Set(['sbi25', 'nace21', 'nace2']);
</script>

<figure class="chain">
	<figcaption id="chain-caption">
		How the standards connect. You can search the three marked ones; every step can map one code to several.
	</figcaption>
	<ol aria-labelledby="chain-caption">
		{#each CHAIN as step (step.id)}
			<li class:searchable={SEARCHABLE.has(step.id)}>
				<span class="box">
					<strong>{step.name}</strong>
					{#if step.same.length > 0}
						<span class="same">= {step.same.join(' = ')}</span>
					{/if}
					<span class="where">{step.where}</span>
					{#if SEARCHABLE.has(step.id)}
						<span class="tag">Searchable</span>
					{/if}
				</span>
				{#if step.hop}
					<span class="hop"><span aria-hidden="true">→</span> <span class="hop-text">{step.hop}</span></span>
				{/if}
			</li>
		{/each}
	</ol>
</figure>

<style>
	.chain {
		margin: var(--space-6) 0;
	}
	figcaption {
		color: var(--text-secondary);
		font-size: var(--text-sm);
		margin-bottom: var(--space-2);
	}
	ol {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: stretch;
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.box {
		display: flex;
		flex-direction: column;
		padding: var(--space-2) var(--space-3);
		border: var(--border-width) solid var(--border-subtle);
		border-radius: var(--radius-md);
		background: var(--surface-card);
		min-width: 8rem;
	}
	.searchable .box {
		border-color: var(--information-border);
		background: var(--information-bg);
	}
	.same,
	.where {
		font-size: var(--text-sm);
		color: var(--text-secondary);
	}
	.tag {
		font-size: var(--text-xs);
		font-weight: var(--weight-semibold);
		color: var(--text-primary);
	}
	.hop {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-xs);
		color: var(--text-secondary);
		max-width: 9rem;
	}
</style>
