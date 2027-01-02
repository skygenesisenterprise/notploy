import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import {
	getConfiguredProduct,
	getWebServerSettings,
	IS_CLOUD,
	isAdminPresent,
} from "@notploy/server";
import { validateRequest } from "@notploy/server/lib/auth";
import { ArrowRight, SignIn } from "@phosphor-icons/react";
import type { GetServerSidePropsContext } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import {
	AuthDivider,
	AuthError,
	OnboardingLayout,
} from "@/components/layouts/onboarding-layout";
import { SignInWithGithub } from "@/components/proprietary/auth/sign-in-with-github";
import { SignInWithGoogle } from "@/components/proprietary/auth/sign-in-with-google";
import { SignInWithSSO } from "@/components/proprietary/sso/sign-in-with-sso";
import { Button } from "@/components/ui/button";
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { type AppLandingPath, resolveLandingPath } from "@/lib/product";
import { cn } from "@/lib/utils";
import { appRouter } from "@/server/api/root";
import { api } from "@/utils/api";
import { generateServerSideHelper } from "@/utils/create-server-helpers";

const LoginSchema = z.object({
	email: z.string().trim().email(),
	password: z.string().min(8),
});

type LoginForm = z.infer<typeof LoginSchema>;

interface Props {
	IS_CLOUD: boolean;
	enforceSSO: boolean;
	landingPath: AppLandingPath;
}

export default function Home({ IS_CLOUD, enforceSSO, landingPath }: Props) {
	const router = useRouter();
	const { data: showSignInWithSSO = true } =
		api.sso.showSignInWithSSO.useQuery();
	const [isLoginLoading, setIsLoginLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const loginForm = useForm<LoginForm>({
		resolver: zodResolver(LoginSchema),
		defaultValues: {
			email: "",
			password: "",
		},
	});

	useEffect(() => {
		const queryError = router.query.error;
		if (!queryError) return;

		const raw = Array.isArray(queryError) ? queryError[0] : queryError;
		if (!raw) return;
		const normalized = raw.replace(/[+_]/g, " ").toLowerCase();

		setError(
			normalized.includes("account not linked")
				? "This account already exists but isn't linked to that sign-in provider yet. Contact your administrator to link it."
				: normalized.includes("access denied")
					? "Access was denied by the identity provider."
					: "We couldn't complete sign-in. Please try again or contact your administrator.",
		);

		const { error: _removed, ...rest } = router.query;
		router.replace({ pathname: router.pathname, query: rest }, undefined, {
			shallow: true,
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [router.query.error]);

	const onSubmit = async (values: LoginForm) => {
		setIsLoginLoading(true);
		try {
			const { data, error } = await authClient.signIn.email({
				email: values.email,
				password: values.password,
			});

			if (error) {
				const isEmailNotVerified =
					error.code === "EMAIL_NOT_VERIFIED" ||
					error.message?.toLowerCase().includes("email not verified");
				if (isEmailNotVerified) {
					const msg =
						"Your email is not verified. We've sent a new verification link to your email.";
					toast.info(msg);
					setError(msg);
					return;
				}
				toast.error(error.message);
				setError(error.message || "An error occurred while logging in");
				return;
			}

			// Better Auth only sets `twoFactorRedirect` when the account actually
			// has a second factor associated (authenticator TOTP or a security
			// key / passkey). Accounts without one fall through to the landing
			// route, so the `/two-factor` hop is conditional on MFA being present.
			if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
				router.replace("/two-factor");
				return;
			}

			toast.success("Logged in successfully");
			router.push(landingPath);
		} catch {
			toast.error("An error occurred while logging in");
		} finally {
			setIsLoginLoading(false);
		}
	};

	const providerCount = (showSignInWithSSO ? 1 : 0) + (IS_CLOUD ? 2 : 0);
	const providerDisplay =
		providerCount <= 1 ? "full" : providerCount === 2 ? "short" : "icon";

	const loginContent = (openSSO?: () => void) => (
		<div className="flex flex-col gap-5">
			<Form {...loginForm}>
				<form
					method="post"
					onSubmit={loginForm.handleSubmit(onSubmit)}
					className="flex flex-col gap-4"
					id="login-form"
				>
					<FormField
						control={loginForm.control}
						name="email"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Email</FormLabel>
								<FormControl>
									<Input
										placeholder="you@example.com"
										autoComplete="email"
										{...field}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<FormField
						control={loginForm.control}
						name="password"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Password</FormLabel>
								<FormControl>
									<Input
										type="password"
										placeholder="************"
										autoComplete="current-password"
										{...field}
									/>
								</FormControl>
								<FormMessage />
							</FormItem>
						)}
					/>
					<Button className="w-full" type="submit" isLoading={isLoginLoading}>
						Continue
						<ArrowRight className="size-4" />
					</Button>
				</form>
			</Form>
			{providerCount > 0 && (
				<>
					<AuthDivider />
					<div
						className={cn(
							"grid gap-2",
							providerCount === 2 && "grid-cols-2",
							providerCount === 3 && "grid-cols-3",
							providerCount === 4 && "grid-cols-4",
						)}
					>
						{openSSO && (
							<Button
								variant="outline"
								className="w-full"
								type="button"
								aria-label="Sign in with SSO"
								title={providerDisplay === "icon" ? "SSO" : undefined}
								onClick={openSSO}
							>
								<SignIn className="size-[18px]" />
								{providerDisplay === "full" && "Sign in with SSO"}
								{providerDisplay === "short" && "SSO"}
							</Button>
						)}
						{IS_CLOUD && <SignInWithGithub display={providerDisplay} />}
						{IS_CLOUD && <SignInWithGoogle display={providerDisplay} />}
					</div>
				</>
			)}
		</div>
	);

	const forgotPasswordLink = IS_CLOUD ? (
		<Link href="/send-reset-password" className="hover:underline">
			Forgot password?
		</Link>
	) : (
		<a
			href="https://docs.notploy.com/docs/core/reset-password"
			target="_blank"
			rel="noreferrer"
			className="hover:underline"
		>
			Forgot password?
		</a>
	);

	return (
		<OnboardingLayout
			title="Sign in"
			description="Enter your email and password to sign in"
			footer={
				IS_CLOUD ? (
					<>
						<span>
							No account? <Link href="/register">Create one</Link>
						</span>
						<span className="ml-auto">{forgotPasswordLink}</span>
					</>
				) : (
					<span className="ml-auto">{forgotPasswordLink}</span>
				)
			}
		>
			{error && <AuthError>{error}</AuthError>}
			{enforceSSO ? (
				<SignInWithSSO enforce landingPath={landingPath} />
			) : showSignInWithSSO ? (
				<SignInWithSSO landingPath={landingPath}>
					{(openSSO) => loginContent(openSSO)}
				</SignInWithSSO>
			) : (
				loginContent()
			)}
		</OnboardingLayout>
	);
}

export async function getServerSideProps(context: GetServerSidePropsContext) {
	const landingPath = resolveLandingPath({
		product: getConfiguredProduct(),
	});
	const helpers = generateServerSideHelper(appRouter, context);
	// Prefetch the public branding so the login/onboarding logo and app name
	// render correctly on the server (no flash of default branding).
	await Promise.all([
		helpers.whitelabeling.getPublic.prefetch(),
		helpers.sso.showSignInWithSSO.prefetch(),
	]);

	if (IS_CLOUD) {
		try {
			const { user } = await validateRequest(context.req);
			if (user) {
				return {
					redirect: {
						permanent: false,
						destination: landingPath,
					},
				};
			}
		} catch {}

		return {
			props: {
				trpcState: helpers.dehydrate(),
				IS_CLOUD: IS_CLOUD,
				enforceSSO: false,
				landingPath,
			},
		};
	}
	const hasAdmin = await isAdminPresent();

	if (!hasAdmin) {
		return {
			redirect: {
				permanent: false,
				destination: "/register",
			},
		};
	}

	const { user } = await validateRequest(context.req);

	if (user) {
		return {
			redirect: {
				permanent: false,
				destination: landingPath,
			},
		};
	}

	const webServerSettings = await getWebServerSettings();

	return {
		props: {
			trpcState: helpers.dehydrate(),
			hasAdmin,
			enforceSSO: webServerSettings?.enforceSSO ?? false,
			landingPath,
		},
	};
}