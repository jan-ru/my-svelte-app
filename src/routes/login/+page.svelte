<!-- src/routes/login/+page.svelte -->
<script lang="ts">
	import LoginForm from '#lib/components/LoginForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Log in – Fetch valuation multiples</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="grid-page">
	<div class="form">
		<h1>Log in</h1>
		<LoginForm configured={data.configured} from={data.from} error={data.error} />
	</div>
</main>

<style>
	.form {
		max-width: 32rem;
	}
</style>
