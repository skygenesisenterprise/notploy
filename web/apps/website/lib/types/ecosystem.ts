export type TechnologyCategory =
	| "containers"
	| "git"
	| "networking"
	| "databases"
	| "messaging"
	| "build"
	| "storage";

export type TechnologyRelationship =
	| "native-integration"
	| "runtime"
	| "deployable"
	| "compatible"
	| "internal";

export interface TechnologyReference {
	id: string;
	name: string;
	logo: string;
	category: TechnologyCategory;
	relationship: TechnologyRelationship;
	description: string;
	destinationId?: string;
	enabled: boolean;
	featured?: boolean;
}

export type ProjectRelationship =
	| "internal"
	| "community"
	| "customer"
	| "open-source";

export interface ShowcaseProject {
	id: string;
	name: string;
	category: string;
	description: string;
	logo?: string;
	website?: string;
	repository?: string;
	caseStudy?: string;
	technologies: string[];
	relationship: ProjectRelationship;
	openSource: boolean;
	deploymentVerified: boolean;
	approvedForPublication: boolean;
	featured: boolean;
}

export type OrganizationRelationship =
	| "customer"
	| "partner"
	| "community"
	| "internal";

export interface OrganizationReference {
	id: string;
	name: string;
	logo: string;
	website?: string;
	caseStudy?: string;
	relationship: OrganizationRelationship;
	usageVerified: boolean;
	approvedForPublication: boolean;
	featured: boolean;
}
