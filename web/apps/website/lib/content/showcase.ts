import type { ShowcaseProject } from "@/lib/types/ecosystem";

/**
 * Public project showcase. Keep this list empty until a project has verified
 * Notploy deployment evidence and publication approval.
 */
export const showcaseProjects: ShowcaseProject[] = [];

export function getVisibleShowcaseProjects(
	projects: ShowcaseProject[] = showcaseProjects,
): ShowcaseProject[] {
	return projects.filter(
		(project) =>
			project.deploymentVerified &&
			project.approvedForPublication &&
			project.featured,
	);
}
