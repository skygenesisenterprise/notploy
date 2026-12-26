export const EXPECTED_HOST: string;
export const EXPECTED_MARKER: string;
export function assertBackendResponse(result: {
	status: number;
	body: string;
	location?: string | null;
}): true;
export function assertCertificateObservation(
	observation: {
		authorized: boolean;
		subject: unknown;
		issuer: unknown;
		san: string;
		validFrom: string;
		validTo: string;
		fingerprint256: string;
		issuerPresent: boolean;
	},
	options?: {
		host?: string;
		now?: number;
		stored?: { fingerprint: string; defaultCertificate?: boolean } | null;
	},
): true;
export function assertStoredCertificate(
	stored: {
		validFrom: string;
		validTo: string;
		defaultCertificate: boolean;
		chainLength: number;
	} | null,
	now?: number,
): true;
export function compareStored(
	before: { fingerprint: string; serial: string; count: number },
	after: { fingerprint: string; serial: string; count: number },
): true;
