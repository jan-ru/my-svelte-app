<script lang="ts">
	import { clientMenu, type ClientMenuView } from '#lib/client/menu';
	import { CLIENT_CHANGED, loadClient } from '#lib/client/session';
	import ClientMenuPanel from './ClientMenuPanel.svelte';

	/**
	 * The Client menu, drawn in the browser while a client is open in this tab. Nothing on the server, on the cached
	 * public copy (mayUseClient is false there), or for someone who may not use the Client page. It reads the stored
	 * client again on every navigation and whenever storeClient or forgetClient announces a change.
	 */
	let { mayUseClient, pathname }: { mayUseClient: boolean; pathname: string } = $props();

	let view = $state<ClientMenuView | undefined>(undefined);

	$effect(() => {
		if (!mayUseClient) {
			view = undefined;
			return;
		}
		const at = pathname;
		const read = (): void => {
			view = clientMenu(loadClient(), at);
		};
		read();
		window.addEventListener(CLIENT_CHANGED, read);
		return () => {
			window.removeEventListener(CLIENT_CHANGED, read);
		};
	});
</script>

{#if view}
	<ClientMenuPanel {view} />
{/if}
