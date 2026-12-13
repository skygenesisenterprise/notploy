import { CaretDown } from "@phosphor-icons/react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export type ServiceNavGroupId =
	| "overview"
	| "deploy"
	| "operate"
	| "data"
	| "settings";

export interface ServiceNavItem {
	value: string;
	label: string;
	group: ServiceNavGroupId;
}

export const serviceNavGroups: Record<ServiceNavGroupId, string> = {
	overview: "Overview",
	deploy: "Deploy",
	operate: "Operate",
	data: "Data & network",
	settings: "Settings",
};

/**
 * Shared vocabulary for service navigation.
 *
 * Every value matches the `TabsContent` value used by the service pages, so a
 * section keeps the same key, label and place across every service.
 */
export const serviceNav = {
	general: { value: "general", label: "General", group: "overview" },
	environment: {
		value: "environment",
		label: "Environment",
		group: "settings",
	},
	domains: { value: "domains", label: "Domains", group: "data" },
	deployments: {
		value: "deployments",
		label: "Deployments",
		group: "deploy",
	},
	previewDeployments: {
		value: "preview-deployments",
		label: "Preview",
		group: "deploy",
	},
	containers: { value: "containers", label: "Containers", group: "deploy" },
	schedules: { value: "schedules", label: "Schedules", group: "deploy" },
	patches: { value: "patches", label: "Patches", group: "deploy" },
	backups: { value: "backups", label: "Backups", group: "data" },
	logs: { value: "logs", label: "Logs", group: "operate" },
	monitoring: { value: "monitoring", label: "Monitoring", group: "operate" },
	advanced: { value: "advanced", label: "Advanced", group: "settings" },
	console: { value: "console", label: "Console", group: "operate" },
	configuration: {
		value: "configuration",
		label: "Configuration",
		group: "settings",
	},
	networking: { value: "networking", label: "Networking", group: "data" },
} satisfies Record<string, ServiceNavItem>;

interface Props {
	items: ServiceNavItem[];
	value: string;
	onValueChange: (value: string) => void;
	className?: string;
}

const ITEM_GAP = 4;
const RULE_WIDTH = 17;
const MORE_RESERVE = 96;
const MEASURE_CLASS =
	"inline-flex items-center whitespace-nowrap px-3 py-1.5 text-sm font-medium";

/**
 * Grouped horizontal navigation shared by every project service.
 *
 * Items keep a stable order inside their group, and groups are separated by a
 * thin rule instead of a second navigation level. When the row runs out of
 * space, the remaining sections move into a `More` menu, so the layout adapts
 * to the service and to the viewport without horizontal scrolling.
 */
export const ServiceNavigation = ({
	items,
	value,
	onValueChange,
	className,
}: Props) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const measureRef = useRef<HTMLDivElement>(null);
	const [visibleCount, setVisibleCount] = useState(items.length);
	const itemKey = items.map((item) => item.value).join("|");

	useEffect(() => {
		const container = containerRef.current;
		const measure = measureRef.current;
		if (!container || !measure) return;

		const update = () => {
			const widths = Array.from(measure.children).map(
				(child) => (child as HTMLElement).offsetWidth,
			);
			if (widths.length === 0) return;

			const available = container.clientWidth;
			const rules = items.reduce(
				(count, item, index) =>
					count + (index > 0 && items[index - 1]?.group !== item.group ? 1 : 0),
				0,
			);
			const total =
				widths.reduce((sum, width) => sum + width, 0) +
				ITEM_GAP * Math.max(0, widths.length - 1) +
				RULE_WIDTH * rules;

			if (total <= available) {
				setVisibleCount(widths.length);
				return;
			}

			// When overflowing, leave room for the More trigger and the group rules.
			const budget = available - MORE_RESERVE;
			let used = 0;
			let count = 0;

			for (const width of widths) {
				const next = used + width + (count > 0 ? ITEM_GAP : 0);
				if (next > budget) break;
				used = next;
				count++;
			}

			setVisibleCount(Math.max(1, Math.min(count, widths.length)));
		};

		update();
		const observer = new ResizeObserver(update);
		observer.observe(container);
		document.fonts?.ready.then(update).catch(() => {});

		return () => observer.disconnect();
	}, [itemKey]);

	const visibleItems = items.slice(0, visibleCount);
	const overflowItems = items.slice(visibleCount);
	const activeOverflow = overflowItems.some((item) => item.value === value);

	const visibleWithRules = visibleItems.map((item, index) => ({
		item,
		showRule: index > 0 && visibleItems[index - 1]?.group !== item.group,
	}));

	const overflowGroups = overflowItems.reduce<
		{ group: ServiceNavGroupId; items: ServiceNavItem[] }[]
	>((groups, item) => {
		const existing = groups.find((group) => group.group === item.group);
		if (existing) {
			existing.items.push(item);
		} else {
			groups.push({ group: item.group, items: [item] });
		}
		return groups;
	}, []);

	return (
		<div
			ref={containerRef}
			className={cn("relative flex min-w-0 flex-1 items-center gap-2", className)}
		>
			<div
				ref={measureRef}
				aria-hidden="true"
				className="pointer-events-none absolute top-0 left-0 -z-10 flex gap-2 opacity-0"
			>
				{items.map((item) => (
					<span key={item.value} className={MEASURE_CLASS}>
						{item.label}
					</span>
				))}
			</div>

			<TabsList className="flex min-w-0 items-center justify-start gap-1 overflow-hidden">
				{visibleWithRules.map(({ item, showRule }) => (
					<Fragment key={item.value}>
						{showRule && (
							<span
								aria-hidden="true"
								className="mx-1 h-4 w-px shrink-0 bg-border"
							/>
						)}
						<TabsTrigger
							value={item.value}
							className="flex-none px-3 whitespace-nowrap"
						>
							{item.label}
						</TabsTrigger>
					</Fragment>
				))}
			</TabsList>

			{overflowItems.length > 0 && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<button
							type="button"
							className={cn(
								"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring",
								activeOverflow && "text-foreground",
							)}
						>
							More
							{activeOverflow && (
								<span className="size-1.5 rounded-full bg-primary" />
							)}
							<CaretDown className="size-3" />
						</button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-56">
						{overflowGroups.map((group, index) => (
							<Fragment key={group.group}>
								{index > 0 && <div className="my-1 h-px bg-border" />}
								<DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
									{serviceNavGroups[group.group]}
								</DropdownMenuLabel>
								{group.items.map((item) => (
									<DropdownMenuItem
										key={item.value}
										onSelect={() => onValueChange(item.value)}
										className={cn(
											item.value === value && "bg-accent text-accent-foreground",
										)}
									>
										{item.label}
									</DropdownMenuItem>
								))}
							</Fragment>
						))}
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</div>
	);
};
