// src/lib/client/opened.ts
// The PDF opened on the Client page, kept in this tab's memory so Save can write into it without asking for it again.
// Browser only: set by the Open form after its upload, never on the server. Gone after a reload, when Save asks.
let opened: { readonly kvk: string; readonly file: File } | null = null;

export function rememberOpened(kvk: string, file: File): void {
	opened = { kvk, file };
}

/** The opened PDF, only when it belongs to this client. */
export const openedFor = (kvk: string): File | null => (opened?.kvk === kvk ? opened.file : null);

export function forgetOpened(): void {
	opened = null;
}
