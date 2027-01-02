import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import {
	getConfiguredProduct,
	IS_CLOUD,
	isAdminPresent,
	validateRequest,
} from "@notploy/server";
import { Plus, UserPlus } from "@phosphor-icons/react";
import type { GetServerSidePropsContext } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { type ComponentProps, useEffect, useState } from "react";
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
import { pushToDataLayer } from "@/lib/analytics";
import { authClient } from "@/lib/auth-client";
import { resolveLandingPath } from "@/lib/product";
import { appRouter } from "@/server/api/root";
import { generateServerSideHelper } from "@/utils/create-server-helpers";

const registerSchema = z
	.object({
		name: z.string().min(1, {
			message: "First name is required",
		}),
		lastName: z.string().min(1, {
			message: "Last name is required",
		}),
		email: z
			.string()
			.min(1, {
				message: "Email is required",
			})
			.trim()
			.email({
				message: "Email must be a valid email",
			}),
		password: z
			.string()
			.min(1, {
				message: "Password is required",
			})
			.refine((password) => password === "" || password.length >= 8, {
				message: "Password must be at least 8 characters",
			}),
		confirmPassword: z
			.string()
			.min(1, {
				message: "Password is required",
			})
			.refine(
				(confirmPassword) =>
					confirmPassword === "" || confirmPassword.length >= 8,
				{
					message: "Password must be at least 8 characters",
				},
			),
	})
	.refine((data) => data.password === data.confirmPassword, {
		message: "Passwords do not match",
		path: ["confirmPassword"],
	});

type Register = z.infer<typeof registerSchema>;

interface Props {
	isCloud: boolean;
}

const Register = ({ isCloud }: Props) => {
	const router = useRouter();
	const [isError, setIsError] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [data, setData] = useState<any>(null);

	const form = useForm<Register>({
		defaultValues: {
			name: "",
			lastName: "",
			email: "",
			password: "",
			confirmPassword: "",
		},
		resolver: zodResolver(registerSchema),
	});

	useEffect(() => {
		form.reset();
	}, [form, form.reset, form.formState.isSubmitSuccessful]);

	const onSubmit = async (values: Register) => {
		const { data, error } = await authClient.signUp.email({
			email: values.email,
			password: values.password,
			name: values.name,
			lastName: values.lastName,
		});

		if (error) {
			setIsError(true);
			setError(error.message || "An error occurred");
		} else {
			toast.success("User registered successfully", {
				duration: 2000,
			});
			if (!isCloud) {
				router.push("/");
			} else {
				pushToDataLayer("sign_up", { method: "email" });
				setData(data);
			}
		}
	};

	const field = (
		name: keyof Register,
		label: string,
		props: ComponentProps<typeof Input> = {},
	) => (
		<FormField
			control={form.control}
			name={name}
			render={({ field }) => (
				<FormItem>
					<FormLabel>{label}</FormLabel>
					<FormControl>
						<Input {...props} {...field} />
					</FormControl>
					<FormMessage />
				</FormItem>
			)}
		/>
	);

	return (
		<OnboardingLayout
			title={isCloud ? "Create your account" : "Set up your server"}
			description={
				isCloud
					? "Deploy apps to a server you own. Setup takes about 5 minutes."
					: "Create the admin account for this instance."
			}
			footer={
				<>
					{isCloud && (
						<>
							Have an account? <Link href="/">Sign in</Link>
							<span className="text-muted-foreground/70">·</span>
						</>
					)}
					<a href="https://notploy.com" target="_blank" rel="noreferrer">
						Need help?
					</a>
				</>
			}
		>
			{isError && <AuthError>{error}</AuthError>}
			{isCloud && data && (
				<div className="rounded-md border border-green-600/25 bg-green-600/10 px-3 py-2 text-sm text-green-600 dark:border-green-500/25 dark:bg-green-500/10 dark:text-green-500">
					Check your inbox (or spam folder) to confirm your account.
				</div>
			)}
			<Form {...form}>
				<form
					method="post"
					onSubmit={form.handleSubmit(onSubmit)}
					className="flex flex-col gap-4"
				>
					<div className="grid grid-cols-2 gap-3">
						{field("name", "First name", {
							placeholder: "John",
							autoComplete: "given-name",
						})}
						{field("lastName", "Last name", {
							placeholder: "Doe",
							autoComplete: "family-name",
						})}
					</div>
					{field("email", "Email", {
						placeholder: "you@example.com",
						autoComplete: "email",
					})}
					{field("password", "Password", {
						type: "password",
						autoComplete: "new-password",
					})}
					{field("confirmPassword", "Confirm password", {
						type: "password",
						autoComplete: "new-password",
					})}
					<Button
						type="submit"
						isLoading={form.formState.isSubmitting}
						className="w-full"
					>
						{isCloud ? <Plus /> : <UserPlus />}
						{isCloud ? "Create account" : "Register"}
					</Button>
				</form>
			</Form>
			{isCloud && (
				<>
					<AuthDivider />
					<div className="grid grid-cols-2 gap-2">
						<SignInWithGithub display="short" />
						<SignInWithGoogle display="short" />
					</div>
				</>
			)}
		</OnboardingLayout>
	);
};

export default Register;

export async function getServerSideProps(context: GetServerSidePropsContext) {
	const helpers = generateServerSideHelper(appRouter, context);
	// Prefetch the public branding so the onboarding logo and app name render
	// correctly on the server (no flash of default branding).
	await helpers.whitelabeling.getPublic.prefetch();

	if (IS_CLOUD) {
		const { user } = await validateRequest(context.req);

		if (user) {
			return {
				redirect: {
					permanent: false,
					destination: resolveLandingPath({
						product: getConfiguredProduct(),
					}),
				},
			};
		}
		return {
			props: {
				trpcState: helpers.dehydrate(),
				isCloud: true,
			},
		};
	}
	const hasAdmin = await isAdminPresent();

	if (hasAdmin) {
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
			isCloud: false,
		},
	};
}
