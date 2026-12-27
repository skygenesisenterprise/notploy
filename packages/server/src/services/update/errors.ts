import type { UpdateErrorCode } from "./types";

/**
 * Structured update error. The `code` is stable and safe to inspect from the
 * API and the CLI; the message is a human-readable explanation.
 */
export class UpdateManagerError extends Error {
	readonly code: UpdateErrorCode;
	readonly details?: Record<string, unknown>;

	constructor(
		code: UpdateErrorCode,
		message: string,
		details?: Record<string, unknown>,
	) {
		super(message);
		this.name = "UpdateManagerError";
		this.code = code;
		this.details = details;
	}
}

export const isUpdateManagerError = (
	error: unknown,
): error is UpdateManagerError => error instanceof UpdateManagerError;

export const updateErrorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

export const updateErrorCode = (error: unknown): UpdateErrorCode | null =>
	isUpdateManagerError(error) ? error.code : null;

export const errorWithCode = (
	code: UpdateErrorCode,
	message: string,
	details?: Record<string, unknown>,
) => new UpdateManagerError(code, message, details);
