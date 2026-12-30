import {
	ArrowRight,
	CheckCircle,
	Circle,
	Plugs,
	X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { HandleProject } from "@/components/dashboard/projects/handle-project";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/utils/api";
import { HomeEyebrow } from "./home-primitives";

const DISMISS_KEY = "notploy.home.onboarding.dismissed";

interface OnboardingProps {
	projects: number;
	services: number;
	servers: number;
	deployments: number;
	canCreateProject: boolean;
	canReadGitProviders: boolean;
}

interface Step {
	id: string;
	label: string;
	done: boolean;
	required: boolean;
}

/**
 * First-run experience: a compact checklist driven by real configuration
 * state. Every step is optional and the panel can be dismissed; a Git provider
 * is never required (Docker Compose and image deployments work without one).
 */
export const HomeOnboarding = ({
	projects,
	services,
	servers,
	deployments,
	canCreateProject,
	canReadGitProviders,
}: OnboardingProps) => {
	const [dismissed, setDismissed] = useState(false);
	const { data: gitProviders } = api.gitProvider.getAll.useQuery(undefined, {
		enabled: canReadGitProviders,
	});

	useEffect(() => {
		try {
			if (window.localStorage.getItem(DISMISS_KEY) === "1") {
				setDismissed(true);
			}
		} catch {
			// Storage unavailable: keep the panel visible.
		}
	}, []);

	if (dismissed) return null;

	const dismiss = () => {
		setDismissed(true);
		try {
			window.localStorage.setItem(DISMISS_KEY, "1");
		} catch {
			// Ignore storage failures.
		}
	};

	const steps: Step[] = [
		{
			id: "project",
			label: "Create your first project",
			done: projects > 0,
			required: false,
		},
		{
			id: "server",
			label: "Connect a server",
			done: servers > 0,
			required: false,
		},
		{
			id: "git",
			label: "Connect a Git provider",
			done: canReadGitProviders && (gitProviders?.length ?? 0) > 0,
			required: false,
		},
		{
			id: "service",
			label: "Create your first service",
			done: services > 0,
			required: false,
		},
		{
			id: "deployment",
			label: "Run your first deployment",
			done: deployments > 0,
			required: false,
		},
	];
	const doneCount = steps.filter((step) => step.done).length;

	return (
		<Card className="min-w-0 gap-0 overflow-hidden py-0">
			<div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
				<HomeEyebrow label="Getting started">
					<span className="font-mono text-[10px] text-muted-foreground">
						{doneCount}/{steps.length}
					</span>
				</HomeEyebrow>
				<Button
					variant="ghost"
					size="icon"
					className="size-6"
					onClick={dismiss}
					aria-label="Dismiss getting started checklist"
				>
					<X className="size-3.5" aria-hidden />
				</Button>
			</div>
			<div className="grid gap-5 px-4 py-5 sm:px-5 lg:grid-cols-[1.1fr_1fr]">
				<div className="flex flex-col gap-3">
					<h2 className="text-xl font-medium tracking-[-0.02em] sm:text-2xl">
						Let's deploy your first application.
					</h2>
					<p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">
						Start with a project, then add an application, a Docker Compose
						stack or a database. Every step below is optional.
					</p>
					<div className="flex flex-wrap items-center gap-2 pt-1">
						{canCreateProject ? <HandleProject /> : null}
						<Button asChild variant="outline" size="sm">
							<Link href="/settings/git-providers">
								<Plugs className="size-4" aria-hidden />
								Connect a Git provider
							</Link>
						</Button>
						<Button asChild variant="outline" size="sm">
							<Link href="/settings/servers">Connect a server</Link>
						</Button>
					</div>
				</div>
				<ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
					{steps.map((step) => (
						<li
							key={step.id}
							className="flex items-center gap-2.5 bg-background/40 px-3 py-2.5"
						>
							{step.done ? (
								<CheckCircle
									className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
									aria-hidden
								/>
							) : (
								<Circle
									className="size-4 shrink-0 text-muted-foreground"
									aria-hidden
								/>
							)}
							<span
								className={`text-[13px] ${
									step.done ? "text-muted-foreground" : "text-foreground"
								}`}
							>
								{step.label}
							</span>
							{step.done ? (
								<span className="ml-auto font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
									Done
								</span>
							) : (
								<ArrowRight
									className="ml-auto size-3.5 text-muted-foreground/60"
									aria-hidden
								/>
							)}
						</li>
					))}
				</ul>
			</div>
		</Card>
	);
};
