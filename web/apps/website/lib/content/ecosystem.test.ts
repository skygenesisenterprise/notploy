import { describe, expect, it } from "vitest";
import { homeSectionOrder } from "./home";
import { getVisibleOrganizations, organizations } from "./customers";
import { getVisibleShowcaseProjects, showcaseProjects } from "./showcase";
import { getVisibleTechnologies, technologies } from "./technologies";
import { resolveDestinationById } from "@/lib/navigation/resolve";
import {
	getEcosystemLayout,
	getMarqueeDuration,
	getMarqueePlayState,
	shouldAnimateMarquee,
} from "@/lib/marquee";
import type {
	OrganizationReference,
	ShowcaseProject,
	TechnologyReference,
} from "@/lib/types/ecosystem";

describe("ecosystem content", () => {
	it("keeps only enabled technologies with unique ids and valid internal destinations", () => {
		const visible = getVisibleTechnologies();
		expect(visible.length).toBeGreaterThan(10);
		expect(new Set(visible.map((technology) => technology.id)).size).toBe(
			visible.length,
		);
		for (const technology of visible) {
			expect(technology.logo.startsWith("/logos/")).toBe(true);
			if (technology.destinationId) {
				const destination = resolveDestinationById(technology.destinationId);
				expect(destination).not.toBeNull();
				expect(destination?.external).toBe(false);
			}
		}
		const disabled: TechnologyReference = {
			id: "disabled",
			name: "Disabled",
			logo: "/logos/docker.svg",
			category: "containers",
			relationship: "runtime",
			description: "Disabled fixture",
			enabled: false,
		};
		expect(getVisibleTechnologies([disabled])).toHaveLength(0);
	});

	it("hides projects without verified deployment and publication approval", () => {
		expect(showcaseProjects).toHaveLength(0);
		const projects: ShowcaseProject[] = [
			{
				id: "verified",
				name: "Verified",
				category: "App",
				description: "Verified project",
				technologies: ["Docker"],
				relationship: "community",
				openSource: true,
				deploymentVerified: true,
				approvedForPublication: true,
				featured: true,
			},
			{
				id: "unverified",
				name: "Unverified",
				category: "App",
				description: "Unverified project",
				technologies: [],
				relationship: "community",
				openSource: true,
				deploymentVerified: false,
				approvedForPublication: true,
				featured: true,
			},
			{
				id: "unapproved",
				name: "Unapproved",
				category: "App",
				description: "Unapproved project",
				technologies: [],
				relationship: "customer",
				openSource: false,
				deploymentVerified: true,
				approvedForPublication: false,
				featured: true,
			},
		];
		expect(getVisibleShowcaseProjects(projects).map((project) => project.id)).toEqual([
			"verified",
		]);
	});

	it("excludes internal, unapproved and unused organisations", () => {
		expect(organizations).toHaveLength(0);
		const base = {
			logo: "/logos/docker.svg",
			usageVerified: true,
			approvedForPublication: true,
			featured: true,
		} as const;
		const items: OrganizationReference[] = [
			{ ...base, id: "approved", name: "Approved", relationship: "customer" },
			{ ...base, id: "internal", name: "Internal", relationship: "internal" },
			{ ...base, id: "unverified", name: "Unverified", relationship: "customer", usageVerified: false },
			{ ...base, id: "unapproved", name: "Unapproved", relationship: "customer", approvedForPublication: false },
		];
		expect(getVisibleOrganizations(items).map((item) => item.id)).toEqual(["approved"]);
	});

	it("hides empty sections and uses static layouts for small collections", () => {
		expect(getEcosystemLayout(0)).toBe("hidden");
		expect(getEcosystemLayout(1)).toBe("static");
		expect(getEcosystemLayout(3)).toBe("static");
		expect(getEcosystemLayout(4)).toBe("marquee");
	});

	it("computes marquee direction, speed and playback helpers", () => {
		expect(getMarqueeDuration(900, 30)).toBe(30);
		expect(getMarqueeDuration(600, 0)).toBe(30);
		expect(
			shouldAnimateMarquee({
				contentWidth: 1200,
				viewportWidth: 800,
				autoPlay: true,
				reducedMotion: false,
			}),
		).toBe(true);
		expect(
			shouldAnimateMarquee({
				contentWidth: 1200,
				viewportWidth: 800,
				autoPlay: true,
				reducedMotion: true,
			}),
		).toBe(false);
		expect(
			shouldAnimateMarquee({
				contentWidth: 400,
				viewportWidth: 1200,
				autoPlay: true,
				reducedMotion: false,
				force: true,
			}),
		).toBe(true);
		expect(
			getMarqueePlayState({
				userPaused: false,
				hovered: false,
				focused: false,
				visible: true,
				documentVisible: true,
				autoPlay: true,
				reducedMotion: false,
			}),
		).toBe("running");
		expect(
			getMarqueePlayState({
				userPaused: true,
				hovered: false,
				focused: false,
				visible: true,
				documentVisible: true,
				autoPlay: true,
				reducedMotion: false,
			}),
		).toBe("paused");
		expect(
			getMarqueePlayState({
				userPaused: false,
				hovered: true,
				focused: false,
				visible: true,
				documentVisible: true,
				autoPlay: true,
				reducedMotion: false,
			}),
		).toBe("paused");
	});

	it("places ecosystem sections at the intended homepage positions", () => {
		expect(homeSectionOrder.indexOf("works-with")).toBe(1);
		expect(homeSectionOrder.indexOf("powered-by")).toBe(
			homeSectionOrder.indexOf("infrastructure") + 1,
		);
		expect(homeSectionOrder.indexOf("trusted-by")).toBe(
			homeSectionOrder.indexOf("stats") + 1,
		);
		expect(homeSectionOrder.indexOf("trusted-by")).toBe(
			homeSectionOrder.indexOf("deployment-options") - 1,
		);
	});
});
