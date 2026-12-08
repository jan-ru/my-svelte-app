import type { LayoutServerLoad } from './$types';

// `admin` and `mayUseClient` only on an interactive request: those are never cached, so neither the Settings link nor
// Use for client can reach the cached public copy that anonymous visitors get.
export const load: LayoutServerLoad = ({ locals }) => ({
	interactive: locals.interactive,
	admin: locals.admin && locals.interactive,
	mayUseClient: locals.mayUseClient && locals.interactive
});
