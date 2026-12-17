<!-- src/routes/financials/client/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MULTIPLES } from '#lib/catalog';
	import { clientPdfName } from '#lib/client/file';
	import { forgetOpened, openedFor, rememberOpened } from '#lib/client/opened';
	import { saveClient } from '#lib/client/save';
	import {
		OPENED_PARAM,
		afterSave,
		clientPageHref,
		clientQueryOf,
		forgetClient,
		kvkOf,
		loadClient,
		onClientPage,
		parseOpened,
		storeClient,
		unsaved,
		type StoredClient
	} from '#lib/client/session';
	import { CLIENT_PATH, INDUSTRY_FROM_LABEL, caseKvkOf, openAction } from '#lib/client/view';
	import Callout from '#lib/components/Callout.svelte';
	import LoginPrompt from '#lib/components/LoginPrompt.svelte';
	import SideLayout from '#lib/components/SideLayout.svelte';
	import ClientMenuPanel from '#lib/components/ClientMenuPanel.svelte';
	import { clientMenu } from '#lib/client/menu';
	import { regionLabel } from '#lib/valuation/country-set';
	import { valuationHref } from '#lib/valuation/nav';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const nav = $derived(data.nav);
	const client = $derived(nav.case);
	const industryNote = $derived(
		data.industryCheck === 'gone'
			? ' (no longer available)'
			: data.industryCheck === 'unchecked'
				? ' (could not be checked)'
				: ''
	);
	const here = $derived(page.url.pathname + page.url.search);
	// whether this tab still holds the PDF the client was opened from (gone after a reload)
	const haveOpened = $derived(client !== null && openedFor(client.kvk) !== null);
	const multiples = $derived(
		MULTIPLES.filter((m) => nav.multiples.includes(m.id))
			.map((m) => m.label)
			.join(', ') || 'None'
	);
	const region = $derived(
		nav.countries.length > 0
			? `${regionLabel(nav.region)}, custom set ${nav.setName || nav.countries.join(', ')}`
			: regionLabel(nav.region)
	);
	const freshHref = $derived(
		form && 'freshHref' in form && typeof form.freshHref === 'string' ? form.freshHref : undefined
	);
	let saveMessage = $state('');
	let saving = $state(false);
	// Save needs scripts; until the page is hydrated its controls stay disabled, so a plain submit cannot reload the page
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});

	// the client this tab carries between pages (session.ts); null until the browser has read it
	let stored = $state<StoredClient | null>(null);
	const notSaved = $derived(stored !== null && unsaved(stored));
	const menuView = $derived.by(() => {
		const q = clientQueryOf(page.url.search);
		return q === null ? undefined : clientMenu({ query: q, saved: q }, page.url.pathname);
	});
	const shownMenu = $derived(menuView && { ...menuView, unsaved: notSaved });

	// Browser only: an $effect never runs on the server. The address is the truth: its client is stored. A bare
	// address goes to the stored client, and the opened marker sets the "not saved yet" baseline once and is dropped.
	// Neither goto can run again: the first leaves an address with a case, the second one without the marker.
	$effect(() => {
		if (!data.authed) {
			// logged out or denied: nothing is read, stored or followed
			stored = null;
			return;
		}
		const query = clientQueryOf(page.url.search);
		const current = loadClient();
		if (query === null) {
			stored = null;
			if (current !== null) void goto(clientPageHref(current), { replace: true });
			return;
		}
		const next = onClientPage(current, query, parseOpened(page.url.searchParams.get(OPENED_PARAM)));
		storeClient(next);
		stored = next;
		if (page.url.searchParams.has(OPENED_PARAM)) void goto(clientPageHref(next), { replace: true, reset: false });
	});

	/** Close client: forget the stored client and the kept PDF; the link then opens the empty Client page. */
	function closeClient(): void {
		forgetClient();
		forgetOpened();
	}

	/** Keeps the uploaded file in the tab, for the client the server opened, so Save does not ask for it again. */
	const keepOpened: SubmitFunction = ({ formData }) => {
		const file = formData.get('file');
		return async ({ result, update }) => {
			if (result.type === 'redirect' && file instanceof File) {
				const kvk = caseKvkOf(result.location);
				if (kvk !== null) rememberOpened(kvk, file);
			}
			await update();
		};
	};

	function download(bytes: Uint8Array, name: string): void {
		const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/pdf' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = name;
		link.click();
		setTimeout(() => {
			URL.revokeObjectURL(url);
		}, 1000);
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (client === null) return;
		const chosen = new FormData(event.currentTarget as HTMLFormElement).get('saveFile');
		const file = openedFor(client.kvk) ?? (chosen instanceof File && chosen.size > 0 ? chosen : null);
		if (file === null) {
			saveMessage = "Choose the client's PDF to save into.";
			return;
		}
		// the baseline is what the page showed when Save started, not what it shows when the write finishes
		const savedQuery = clientQueryOf(page.url.search);
		const savedKvk = client.kvk;
		saving = true;
		saveMessage = '';
		try {
			// pdf-lib is loaded only now, so the page carries no PDF code until Save is used
			const { writeClientPdf } = await import('#lib/client/pdf-write');
			const saved = await saveClient(
				new Uint8Array(await file.arrayBuffer()),
				{ ...nav, industry: data.savedIndustry },
				data.from,
				new Date(),
				writeClientPdf
			);
			if (saved.ok) {
				download(saved.bytes, saved.name);
				// the query Save started with is the new baseline, unless the open client changed meanwhile
				if (stored !== null && savedQuery !== null && kvkOf(stored) === savedKvk) {
					stored = afterSave({ query: savedQuery, saved: stored.saved });
					storeClient(stored);
				}
			} else saveMessage = saved.error;
		} catch {
			saveMessage = 'Could not save the client. Try again.';
		} finally {
			saving = false;
		}
	}
</script>

<svelte:head>
	<title>{client ? `${client.name} – client` : 'Client'} – Fetch valuation multiples</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<SideLayout>
	{#snippet menu()}
		{#if shownMenu}
			<ClientMenuPanel view={shownMenu} />
		{/if}
	{/snippet}
	<main>
		<h1>{client ? client.name : 'Client'}</h1>
		<p class="note">
			Open a client from its KvK extract, or from a client PDF saved here before. Save puts the client's valuation
			settings inside the PDF; nothing is stored on the server.
		</p>

		{#if !data.authed}
			{#if data.configured && data.denied}
				<Callout variant="critical">Your account does not have access to this page. Ask an administrator.</Callout>
			{:else if data.configured}
				<LoginPrompt from={here}>to open a client.</LoginPrompt>
			{:else}
				<Callout variant="negative">This page is not configured on this deployment.</Callout>
			{/if}
		{:else}
			<form
				method="POST"
				action={openAction(nav, data.from)}
				enctype="multipart/form-data"
				class="upload"
				aria-label="Open a client"
				use:enhance={keepOpened}
			>
				<label for="client-file">Client PDF or KvK extract</label>
				<input
					id="client-file"
					name="file"
					type="file"
					accept=".pdf,application/pdf"
					required
					aria-describedby="open-hint"
				/>
				<button type="submit">{client ? 'Open another client' : 'Open client'}</button>
				<span class="hint" id="open-hint"
					>Read once and not stored. Only the company name, KvK number, SBI codes and the saved settings are kept, in
					the page address and this tab's storage, which is cleared when the tab closes or you log out.</span
				>
			</form>
			{#if form?.message}
				<Callout variant="negative"
					>{form.message}{#if freshHref}
						<a href={freshHref}>Start fresh from the extract</a>
					{/if}</Callout
				>
			{/if}

			{#if client}
				<h2>Summary</h2>
				<div role="status">
					{#if notSaved}
						<Callout variant="info">Not saved yet: Save client keeps these settings in the PDF.</Callout>
					{/if}
				</div>
				<dl class="summary">
					<dt>KvK number</dt>
					<dd>{client.kvk}</dd>
					<dt>SBI activities</dt>
					<dd>
						<ul>
							{#each client.activities as activity (activity.code)}
								<li>{activity.code} {activity.title}{activity.main ? ' (main)' : ''}</li>
							{/each}
						</ul>
					</dd>
					<dt>Damodaran industry</dt>
					<dd>
						{data.savedIndustry ? `${data.savedIndustry}${industryNote}` : 'None chosen'}{#if data.from}
							, {INDUSTRY_FROM_LABEL[data.from]}
						{/if}{#if nav.why}
							. Reason: {nav.why}
						{/if}
					</dd>
					<dt>Figures</dt>
					<dd>{nav.company ? `${nav.company.name} (${nav.company.currency})` : 'None uploaded'}</dd>
					<dt>Peers</dt>
					<dd>{nav.peers.length > 0 ? nav.peers.join(', ') : 'None'}</dd>
					<dt>Multiples</dt>
					<dd>{multiples}</dd>
					<dt>Region</dt>
					<dd>{region}</dd>
				</dl>
				<p><a href={valuationHref(nav)}>Change these on the Valuation page</a></p>
				<p><a href={CLIENT_PATH} onclick={closeClient}>Close client</a></p>

				<h2>Save client</h2>
				<form class="upload" aria-label="Save client" onsubmit={save}>
					{#if !haveOpened}
						<label for="save-file">The client's PDF</label>
						<input
							id="save-file"
							name="saveFile"
							type="file"
							accept=".pdf,application/pdf"
							required
							disabled={!hydrated}
							aria-describedby="save-hint"
						/>
					{/if}
					<button type="submit" disabled={saving || !hydrated} aria-describedby="save-hint">Save client</button>
					<span class="hint" id="save-hint"
						>{haveOpened ? 'Saves into the PDF you opened. ' : ''}Downloads {clientPdfName(client.name)} with these
						settings inside. Needs JavaScript; the PDF does not leave your browser.</span
					>
				</form>
				{#if saveMessage}
					<Callout variant="negative">{saveMessage}</Callout>
				{/if}
			{/if}
		{/if}
	</main>
</SideLayout>

<style>
	main {
		min-width: 0;
		padding: 0 0 var(--space-12);
	}
	.note {
		color: var(--text-secondary);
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
	.summary {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--space-1) var(--space-4);
	}
	.summary dt {
		font-weight: 600;
	}
	.summary dd {
		margin: 0;
	}
	.summary ul {
		margin: 0;
		padding-left: var(--space-4);
	}
</style>
