/**
 * Copy text to the clipboard. Returns false when the browser refuses access or
 * no clipboard implementation exists, so callers can show failure feedback.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		return false;
	}
	return false;
}
