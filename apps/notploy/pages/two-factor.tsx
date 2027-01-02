import { getConfiguredProduct } from "@notploy/server";
import {
	resolvePendingTwoFactorChallenge,
	validateRequest,
} from "@notploy/server/lib/auth";
import { CircleNotch, Fingerprint } from "@phosphor-icons/react";
import {
	browserSupportsWebAuthn,
	startAuthentication,
} from "@simplewebauthn/browser";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import type { GetServerSidePropsContext } from "next";
import { useRouter } from "next/router";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	AuthError,
	OnboardingLayout,
} from "@/components/layouts/onboarding-layout";
import { Button } from "@/components/ui/button";
import { CardDescription } from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSeparator,
	InputOTPSlot,
} from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { type AppLandingPath, resolveLandingPath } from "@/lib/product";
import {
	getSecurityKeyQrLoginStatus,
	isCeremonyCancellation,
	requestWebAuthnTwoFactorOptions,
	startSecurityKeyQrLogin,
	type TwoFactorMethod,
	verifySecurityKeyBackupCode,
	verifyWebAuthnTwoFactor,
	type WebAuthnTwoFactorOptions,
} from "@/lib/webauthn-two-factor";
import { appRouter } from "@/server/api/root";
import { generateServerSideHelper } from "@/utils/create-server-helpers";

interface Props {
	/** Environment landing route reached once the second factor is verified. */
	landingPath: AppLandingPath;
	/**
	 * Factor the pending account must present, resolved on the server from the
	 * signed two-factor cookie so the page renders the right panel immediately.
	 * Fixed for the lifetime of the challenge, so it is a prop, not state.
	 */
	twoFactorMethod: TwoFactorMethod | null;
}

/**
 * Second-factor challenge for a sign-in that passed its password.
 *
 * Better Auth leaves a pending two-factor cookie after the password step when
 * the account has a second factor; this page completes it (authenticator codes,
 * a security key, or a backup code) and then sends the user to the environment
 * landing route. The `getServerSideProps` guards below keep the page off the
 * history: a signed-in visitor goes straight to the landing route and a visit
 * without a pending challenge goes back to sign-in.
 */
export default function TwoFactor({
	landingPath,
	twoFactorMethod,
}: Props) {
	const router = useRouter();
	const [isTwoFactorLoading, setIsTwoFactorLoading] = useState(false);
	const [isBackupCodeLoading, setIsBackupCodeLoading] = useState(false);
	const [isWebAuthnSupported, setIsWebAuthnSupported] = useState(false);
	const [securityKeyOptions, setSecurityKeyOptions] =
		useState<WebAuthnTwoFactorOptions | null>(null);
	const [hasSecurityKey, setHasSecurityKey] = useState(false);
	const [hasNoSecurityKey, setHasNoSecurityKey] = useState(false);
	const [isSecurityKeyLoading, setIsSecurityKeyLoading] = useState(false);
	const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
	const [qrExpired, setQrExpired] = useState(false);
	const [qrNonce, setQrNonce] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [twoFactorCode, setTwoFactorCode] = useState("");
	const [isBackupCodeModalOpen, setIsBackupCodeModalOpen] = useState(false);
	const [backupCode, setBackupCode] = useState("");

	useEffect(() => {
		setIsWebAuthnSupported(browserSupportsWebAuthn());
	}, []);

	const loadSecurityKeyOptions = useCallback(async () => {
		const { options, error } = await requestWebAuthnTwoFactorOptions();
		setSecurityKeyOptions(options);
		setHasSecurityKey(!!options);
		setHasNoSecurityKey(error?.code === "NO_SECURITY_KEY");
	}, []);

	// The password step already left a pending token, so the challenge can be
	// requested as soon as the page renders. Accounts without a key keep the
	// code form only.
	useEffect(() => {
		if (!isWebAuthnSupported) return;
		if (twoFactorMethod === "totp") {
			setSecurityKeyOptions(null);
			setHasSecurityKey(false);
			setHasNoSecurityKey(false);
			return;
		}
		loadSecurityKeyOptions().catch(() => setSecurityKeyOptions(null));
	}, [isWebAuthnSupported, twoFactorMethod, loadSecurityKeyOptions]);

	// Security-key mode completes the password step by scanning a QR code with a
	// phone already signed in to the account. The waiting browser polls until
	// the phone approves, then receives its session cookie.
	useEffect(() => {
		if (twoFactorMethod !== "securityKey") {
			setQrCodeUrl(null);
			setQrExpired(false);
			return;
		}

		let cancelled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let requestId: string | null = null;
		let failures = 0;

		const poll = async () => {
			if (cancelled || !requestId) return;
			const { status, token, error } =
				await getSecurityKeyQrLoginStatus(requestId);
			if (cancelled) return;

			if (status === "approved" && token) {
				toast.success("Logged in successfully");
				router.push(landingPath);
				return;
			}
			if (status === "expired") {
				setQrExpired(true);
				return;
			}

			// A transient failure (network, dev server reload) must not remove the
			// QR while it is still valid on screen; only repeated failures give up.
			failures = error ? failures + 1 : 0;
			if (failures >= 5) {
				setQrExpired(true);
				return;
			}
			timer = setTimeout(poll, 2000);
		};

		(async () => {
			const { request, error } = await startSecurityKeyQrLogin();
			if (cancelled) return;
			if (error || !request) {
				setQrExpired(true);
				toast.error(error?.message ?? "Could not prepare the QR code");
				return;
			}

			requestId = request.requestId;
			const qr = await QRCode.toDataURL(request.url, { margin: 1, width: 240 });
			if (cancelled) return;
			setQrCodeUrl(qr);
			setQrExpired(false);
			timer = setTimeout(poll, 1500);
		})().catch(() => {
			if (!cancelled) setQrExpired(true);
		});

		return () => {
			cancelled = true;
			if (timer) clearTimeout(timer);
		};
	}, [twoFactorMethod, qrNonce, router, landingPath]);

	const onSecurityKeySubmit = async () => {
		if (!securityKeyOptions) return;

		setIsSecurityKeyLoading(true);
		try {
			const assertion = await startAuthentication({
				optionsJSON: securityKeyOptions,
			});
			const { token, error: verifyError } =
				await verifyWebAuthnTwoFactor(assertion);

			if (verifyError || !token) {
				const message =
					verifyError?.message ??
					"The security key could not be verified. Try again.";
				toast.error(message);
				setError(message);
				// The challenge is single use: fetch a fresh one for the retry.
				await loadSecurityKeyOptions();
				return;
			}

			toast.success("Logged in successfully");
			router.push(landingPath);
		} catch (caught) {
			if (!isCeremonyCancellation(caught)) {
				const message =
					caught instanceof Error
						? caught.message
						: "The security key could not be verified. Try again.";
				toast.error(message);
				setError(message);
				await loadSecurityKeyOptions();
			}
		} finally {
			setIsSecurityKeyLoading(false);
		}
	};

	const onTwoFactorSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		// Key-only accounts have no code input: Enter must not reach this path.
		if (twoFactorMethod === "securityKey") return;
		if (twoFactorCode.length !== 6) {
			toast.error("Please enter a valid 6-digit code");
			return;
		}

		setIsTwoFactorLoading(true);
		try {
			const { error } = await authClient.twoFactor.verifyTotp({
				code: twoFactorCode.replace(/\s/g, ""),
			});

			if (error) {
				toast.error(error.message);
				setError(error.message || "An error occurred while verifying 2FA code");
				return;
			}

			toast.success("Logged in successfully");
			router.push(landingPath);
		} catch {
			toast.error("An error occurred while verifying 2FA code");
		} finally {
			setIsTwoFactorLoading(false);
		}
	};

	const onBackupCodeSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (backupCode.length < 8) {
			toast.error("Please enter a valid backup code");
			return;
		}

		setIsBackupCodeLoading(true);
		try {
			// A key-only account has its own single-use codes: better-auth's are
			// tied to an authenticator app it does not have.
			const { token, error: securityKeyError } =
				twoFactorMethod === "securityKey"
					? await verifySecurityKeyBackupCode(backupCode.trim())
					: { token: null, error: null };

			if (twoFactorMethod === "securityKey") {
				if (securityKeyError || !token) {
					const message =
						securityKeyError?.message ??
						"This backup code is invalid or was already used.";
					toast.error(message);
					setError(message);
					return;
				}

				toast.success("Logged in successfully");
				router.push(landingPath);
				return;
			}

			const { error } = await authClient.twoFactor.verifyBackupCode({
				code: backupCode.trim(),
			});

			if (error) {
				toast.error(error.message);
				setError(
					error.message || "An error occurred while verifying backup code",
				);
				return;
			}

			toast.success("Logged in successfully");
			router.push(landingPath);
		} catch {
			toast.error("An error occurred while verifying backup code");
		} finally {
			setIsBackupCodeLoading(false);
		}
	};

	return (
		<OnboardingLayout
			title="Two-factor authentication"
			description={
				twoFactorMethod === "securityKey"
					? "Approve this sign-in with your security key, or use a backup code."
					: "Enter the 6-digit code from your authenticator app."
			}
		>
			{error && <AuthError>{error}</AuthError>}
			<form
				method="post"
				onSubmit={onTwoFactorSubmit}
				className="flex flex-col gap-5"
				id="two-factor-form"
				autoComplete="on"
			>
				<div className="flex flex-col gap-2">
					{twoFactorMethod === "securityKey" ? (
						<>
							<Label>Scan to approve</Label>
							{qrExpired ? (
								<div className="flex flex-col items-center gap-2 rounded-lg border p-4">
									<CardDescription>This QR code expired.</CardDescription>
									<Button
										type="button"
										variant="outline"
										onClick={() => setQrNonce((nonce) => nonce + 1)}
									>
										Show a new QR code
									</Button>
								</div>
							) : qrCodeUrl ? (
								<div className="flex flex-col items-center gap-2 rounded-lg border p-4">
									{/** biome-ignore lint/performance/noImgElement: generated data URL */}
									<img
										src={qrCodeUrl}
										alt="QR code to approve this sign-in"
										className="size-44 rounded bg-white p-2"
									/>
									<CardDescription className="text-center">
										Scan with your phone while signed in to this account to
										approve the sign-in.
									</CardDescription>
								</div>
							) : (
								<div className="flex items-center justify-center rounded-lg border p-6">
									<CircleNotch className="size-5 animate-spin text-muted-foreground" />
								</div>
							)}
							<div className="my-1 flex items-center gap-3">
								<span className="h-px flex-1 bg-border" />
								<span className="text-xs uppercase text-muted-foreground">
									or
								</span>
								<span className="h-px flex-1 bg-border" />
							</div>
							<Button
								variant="outline"
								className="w-full"
								type="button"
								disabled={!securityKeyOptions}
								isLoading={isSecurityKeyLoading}
								onClick={onSecurityKeySubmit}
							>
								<Fingerprint className="size-4" />
								Use a security key on this device
							</Button>
							{hasNoSecurityKey && (
								<CardDescription>
									No security key could be used for this sign-in. Use one of
									your backup codes instead.
								</CardDescription>
							)}
						</>
					) : (
						<>
							<Label htmlFor="totp-code">2FA Code</Label>
							<InputOTP
								id="totp-code"
								name="totp"
								value={twoFactorCode}
								onChange={setTwoFactorCode}
								maxLength={6}
								pattern={REGEXP_ONLY_DIGITS}
								autoFocus
							>
								<InputOTPGroup>
									<InputOTPSlot index={0} />
									<InputOTPSlot index={1} />
									<InputOTPSlot index={2} />
								</InputOTPGroup>
								<InputOTPSeparator />
								<InputOTPGroup>
									<InputOTPSlot index={3} />
									<InputOTPSlot index={4} />
									<InputOTPSlot index={5} />
								</InputOTPGroup>
							</InputOTP>
							<CardDescription>
								Enter the 6-digit code from your authenticator app
							</CardDescription>
							<button
								type="button"
								onClick={() => setIsBackupCodeModalOpen(true)}
								className="mt-2 self-start text-sm text-muted-foreground hover:text-foreground"
							>
								Lost access to your authenticator app?
							</button>
							{isWebAuthnSupported && hasSecurityKey && (
								<>
									<div className="my-1 flex items-center gap-3">
										<span className="h-px flex-1 bg-border" />
										<span className="text-xs uppercase text-muted-foreground">
											or
										</span>
										<span className="h-px flex-1 bg-border" />
									</div>
									<Button
										variant="outline"
										className="w-full"
										type="button"
										disabled={!securityKeyOptions}
										isLoading={isSecurityKeyLoading}
										onClick={onSecurityKeySubmit}
									>
										<Fingerprint className="size-4" />
										Use a security key
									</Button>
									<CardDescription>
										Use a hardware key or a security key stored in your
										browser or password manager (Bitwarden, 1Password,
										iCloud Keychain).
									</CardDescription>
								</>
							)}
							{isWebAuthnSupported && hasNoSecurityKey && (
								<CardDescription>
									No security key is registered on this account. After
									signing in, add one from Profile → Security to use it next
									time.
								</CardDescription>
							)}
						</>
					)}
				</div>

				<div className="grid grid-cols-2 gap-4">
					<Button
						variant="outline"
						className="w-full"
						type="button"
						onClick={() => router.push("/")}
					>
						Back
					</Button>
					{twoFactorMethod === "securityKey" ? (
						<Button
							className="w-full"
							type="button"
							onClick={() => setIsBackupCodeModalOpen(true)}
						>
							Use a backup code
						</Button>
					) : (
						<Button
							className="w-full"
							type="submit"
							isLoading={isTwoFactorLoading}
						>
							Verify
						</Button>
					)}
				</div>
			</form>

			<Dialog
				open={isBackupCodeModalOpen}
				onOpenChange={setIsBackupCodeModalOpen}
			>
				<DialogContent className="sm:max-w-sm">
					<DialogHeader>
						<DialogTitle>Enter Backup Code</DialogTitle>
						<DialogDescription>
							Enter one of your backup codes to access your account
						</DialogDescription>
					</DialogHeader>

					<form
						method="post"
						onSubmit={onBackupCodeSubmit}
						className="space-y-4"
					>
						<div className="flex flex-col gap-2">
							<Label htmlFor="backup-code">Backup Code</Label>
							<Input
								id="backup-code"
								value={backupCode}
								onChange={(e) => setBackupCode(e.target.value)}
								placeholder="Enter your backup code"
								className="font-mono"
								autoFocus
							/>
							<CardDescription>
								Enter one of the backup codes you received when setting up
								2FA
							</CardDescription>
						</div>

						<div className="flex gap-4">
							<Button
								variant="outline"
								className="w-full"
								type="button"
								onClick={() => {
									setIsBackupCodeModalOpen(false);
									setBackupCode("");
								}}
							>
								Cancel
							</Button>
							<Button
								className="w-full"
								type="submit"
								isLoading={isBackupCodeLoading}
							>
								Verify
							</Button>
						</div>
					</form>
				</DialogContent>
			</Dialog>
		</OnboardingLayout>
	);
}

export async function getServerSideProps(context: GetServerSidePropsContext) {
	const landingPath = resolveLandingPath({
		product: getConfiguredProduct(),
	});
	const helpers = generateServerSideHelper(appRouter, context);
	// Prefetch the public branding so the onboarding logo and app name render
	// correctly on the server (no flash of default branding).
	await helpers.whitelabeling.getPublic.prefetch();

	// A signed-in visitor has nothing left to verify: send them to the landing.
	const { user } = await validateRequest(context.req);
	if (user) {
		return {
			redirect: {
				permanent: false,
				destination: landingPath,
			},
		};
	}

	// Without a pending challenge there is no second factor to complete, so the
	// page would be a dead end: return to sign-in.
	const challenge = await resolvePendingTwoFactorChallenge(context.req);
	if (!challenge) {
		return {
			redirect: {
				permanent: false,
				destination: "/",
			},
		};
	}

	return {
		props: {
			trpcState: helpers.dehydrate(),
			landingPath,
			twoFactorMethod: challenge.method,
		},
	};
}