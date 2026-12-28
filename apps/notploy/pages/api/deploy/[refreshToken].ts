import {
	getBitbucketHeaders,
	IS_CLOUD,
	shouldDeploy,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { eq } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";
import { applications } from "@/server/db/schema";
import type { DeploymentJob } from "@/server/queues/queue-types";
import { myQueue } from "@/server/queues/queueSetup";
import { deploy } from "@/server/utils/deploy";
import {
	claimWebhookDelivery,
	completeWebhookDelivery,
	getWebhookDeliveryId,
	getWebhookEvent,
	getWebhookProvider,
	getWebhookSecret,
	isBranchDeleted,
	isPingEvent,
	isPushEvent,
	isTagRef,
	readWebhookBody,
	sendWebhookError,
	sendWebhookQueued,
	sendWebhookSkipped,
	verifyWebhookSignature,
} from "@/server/utils/deploy-webhook";
import { GithubWebhookRequestError } from "@/server/utils/github-webhook";

/**
 * Log a webhook handler error server-side without leaking its shape to the HTTP
 * response. Drizzle errors carry the raw SQL query, column list and parameters,
 * so we never forward the error object to the client.
 */
export const logWebhookError = (context: string, error: unknown) => {
	console.error(context, error);
};

/**
 * Helper function to get package_version from registry_package events
 */
const getPackageVersion = (headers: any, body: any) => {
	const event = headers["x-github-event"];
	if (event === "registry_package") {
		return body.registry_package?.package_version;
	}
	return null;
};

// Signatures are computed over the raw bytes sent by the provider, so the body
// must not be parsed and re-serialized before verification.
export const config = {
	api: {
		bodyParser: false,
	},
};

export default async function handler(
	req: NextApiRequest,
	res: NextApiResponse,
) {
	const { refreshToken } = req.query;

	if (req.method !== "POST") {
		sendWebhookError(
			res,
			405,
			"METHOD_NOT_ALLOWED",
			"Webhook endpoint only accepts POST requests",
		);
		return;
	}

	try {
		const application = await db.query.applications.findFirst({
			where: eq(applications.refreshToken, refreshToken as string),
			with: {
				environment: {
					with: {
						project: true,
					},
				},
				bitbucket: true,
				github: {
					columns: { githubWebhookSecret: true },
				},
			},
		});

		if (!application) {
			sendWebhookError(res, 404, "NOT_FOUND", "Application Not Found");
			return;
		}

		let rawBody: string;
		let body: any;
		try {
			({ rawBody, body } = await readWebhookBody(req));
		} catch (error) {
			const status =
				error instanceof GithubWebhookRequestError ? error.status : 400;
			sendWebhookError(
				res,
				status,
				"INVALID_REQUEST",
				"Invalid webhook request",
			);
			return;
		}

		const headers = req.headers;
		const provider = getWebhookProvider(headers);
		const event = getWebhookEvent(headers, provider);
		const secret = getWebhookSecret(
			provider === "github"
				? (application.github?.githubWebhookSecret ?? null)
				: null,
		);

		const signatureValid = await verifyWebhookSignature({
			provider,
			headers,
			rawBody,
			secret,
		});
		if (!signatureValid) {
			sendWebhookError(res, 401, "INVALID_SIGNATURE", "Unauthorized");
			return;
		}

		if (isPingEvent(provider, event)) {
			res.status(200).json({ message: "Ping received, webhook is active" });
			return;
		}

		if (!application.autoDeploy) {
			sendWebhookSkipped(
				res,
				"AUTO_DEPLOY_DISABLED",
				"Automatic deployments are disabled for this application",
			);
			return;
		}

		const deploymentTitle = extractCommitMessage(headers, body);
		const deploymentHash = extractHash(headers, body);
		const sourceType = application.sourceType;

		if (sourceType === "docker") {
			const applicationImageName = extractImageName(application.dockerImage);
			const applicationDockerTag = extractImageTag(application.dockerImage);

			const webhookImageName = extractImageNameFromRequest(headers, body);
			const webhookDockerTag = extractImageTagFromRequest(headers, body);

			if (!applicationImageName) {
				sendWebhookSkipped(
					res,
					"DOCKER_IMAGE_NOT_CONFIGURED",
					"Application Docker Image Name Not Found",
				);
				return;
			}

			// If webhook provides image information, validate it matches the configured image
			// If webhook doesn't provide image information, fall back to using the configured image (backward compatibility)
			if (webhookImageName) {
				if (webhookImageName !== applicationImageName) {
					sendWebhookSkipped(
						res,
						"IMAGE_NAME_MISMATCH",
						`Application Image Name (${applicationImageName}) doesn't match request event payload Image Name (${webhookImageName}).`,
					);
					return;
				}

				if (!applicationDockerTag) {
					sendWebhookSkipped(
						res,
						"IMAGE_TAG_MISMATCH",
						"Application Docker Tag Not Found",
					);
					return;
				}

				if (webhookDockerTag && webhookDockerTag !== applicationDockerTag) {
					sendWebhookSkipped(
						res,
						"IMAGE_TAG_MISMATCH",
						`Application Image Tag (${applicationDockerTag}) doesn't match request event payload Image Tag (${webhookDockerTag}).`,
					);
					return;
				}
			}
		} else {
			const expectedProvider =
				sourceType === "github" || sourceType === "gitlab"
					? sourceType
					: sourceType === "bitbucket" || sourceType === "gitea"
						? sourceType
						: sourceType === "git"
							? "git"
							: null;

			if (!provider) {
				sendWebhookError(
					res,
					400,
					"MISSING_PROVIDER_HEADER",
					"Missing or unsupported webhook provider header",
				);
				return;
			}
			if (expectedProvider && expectedProvider !== "git" && provider !== expectedProvider) {
				sendWebhookError(
					res,
					400,
					"INVALID_PROVIDER",
					"Webhook provider does not match application source",
				);
				return;
			}
			if (!isPushEvent(provider, event)) {
				sendWebhookSkipped(
					res,
					"UNSUPPORTED_EVENT",
					"Webhook event is not a push event",
				);
				return;
			}
			if (isBranchDeleted(body)) {
				sendWebhookSkipped(res, "BRANCH_DELETED", "Branch deletion ignored");
				return;
			}

			if (isTagRef(body)) {
				if (application.triggerType !== "tag") {
					sendWebhookSkipped(
						res,
						"TAG_NOT_ENABLED",
						"Tag pushes are not enabled for this application",
					);
					return;
				}
			} else {
				const branchName = extractBranchName(headers, body);
				const expectedBranch =
					sourceType === "github"
						? application.branch
						: sourceType === "gitlab"
							? application.gitlabBranch
							: sourceType === "bitbucket"
								? application.bitbucketBranch
								: sourceType === "gitea"
									? application.giteaBranch
									: application.customGitBranch;
				if (!branchName || branchName !== expectedBranch) {
					sendWebhookSkipped(
						res,
						"BRANCH_MISMATCH",
						"Webhook branch does not match configured branch",
					);
					return;
				}
			}

			const normalizedCommits: string[] = Array.isArray(body?.commits)
				? body.commits.flatMap((commit: any) => [
						...(commit.added || []),
						...(commit.modified || []),
						...(commit.removed || []),
					])
				: [];

			let committedPaths: string[] = normalizedCommits;
			if (
				provider === "bitbucket" &&
				application.watchPaths &&
				application.watchPaths.length > 0
			) {
				committedPaths = await extractCommittedPaths(
					body,
					application.bitbucket,
					application.bitbucketRepositorySlug ||
						application.bitbucketRepository ||
						"",
				);
			}

			const shouldDeployPaths = shouldDeploy(
				application.watchPaths,
				committedPaths,
			);
			if (!shouldDeployPaths) {
				sendWebhookSkipped(
					res,
					"WATCH_PATHS_MISMATCH",
					"Changed paths do not match configured watch paths",
				);
				return;
			}
		}

		const deliveryId = getWebhookDeliveryId(headers);
		const deliveryProvider =
			provider ?? (sourceType === "docker" ? "dockerhub" : "raw");
		const resourceId = application.applicationId as string;
		const claimed = await claimWebhookDelivery({
			provider: deliveryProvider,
			deliveryId,
			event: event ?? "push",
			resourceId,
		});
		if (claimed === "duplicate") {
			sendWebhookSkipped(
				res,
				"DUPLICATE_DELIVERY",
				"Duplicate delivery ignored",
			);
			return;
		}

		try {
			const jobData: DeploymentJob = {
				applicationId: resourceId,
				titleLog: deploymentTitle,
				...(deploymentHash && { descriptionLog: `Hash: ${deploymentHash}` }),
				type: "deploy",
				applicationType: "application",
				server: !!application.serverId,
			};

			if (IS_CLOUD && application.serverId) {
				jobData.serverId = application.serverId;
				await deploy(jobData);
			} else {
				await myQueue.add(
					"deployments",
					{ ...jobData },
					{
						removeOnComplete: true,
						removeOnFail: true,
					},
				);
			}
			await completeWebhookDelivery({
				provider: deliveryProvider,
				resourceId,
				deliveryId,
				status: "processed",
			}).catch((error) => {
				logWebhookError("Error marking webhook delivery processed:", error);
			});
		} catch (error) {
			logWebhookError("Error deploying Application:", error);
			await completeWebhookDelivery({
				provider: deliveryProvider,
				resourceId,
				deliveryId,
				status: "failed",
				errorMessage: "ENQUEUE_FAILED",
			}).catch(() => undefined);
			sendWebhookError(
				res,
				500,
				"ENQUEUE_FAILED",
				"Error deploying Application",
			);
			return;
		}

		sendWebhookQueued(res);
	} catch (error) {
		logWebhookError("Error deploying Application:", error);
		sendWebhookError(
			res,
			500,
			"INTERNAL_ERROR",
			"Error deploying Application",
		);
	}
}

/**
 * Return the image name without the tag
 * Example: "my-image" => "my-image"
 * Example: "my-image:latest" => "my-image"
 * Example: "my-image:1.0.0" => "my-image"
 * Example: "myregistryhost:5000/fedora/httpd:version1.0" => "myregistryhost:5000/fedora/httpd"
 * @link https://docs.docker.com/reference/cli/docker/image/tag/
 */
export function extractImageName(dockerImage: string | null): string | null {
	if (!dockerImage || typeof dockerImage !== "string") {
		return null;
	}

	// Handle case where there's no tag (no colon or colon is part of port number)
	const lastColonIndex = dockerImage.lastIndexOf(":");
	if (lastColonIndex === -1) {
		return dockerImage;
	}

	// Check if the part after the last colon looks like a tag (not a port number)
	// Port numbers are typically 1-5 digits, tags are usually longer or contain letters
	const afterColon = dockerImage.substring(lastColonIndex + 1);
	const isPortNumber = /^\d{1,5}$/.test(afterColon);

	// If it's a port number (like registry:5000/image), don't split
	if (isPortNumber) {
		return dockerImage;
	}

	// Otherwise, split at the last colon to get image name
	return dockerImage.substring(0, lastColonIndex);
}

/**
 * Return the last part of the image name, which is the tag
 * Example: "my-image" => null
 * Example: "my-image:latest" => "latest"
 * Example: "my-image:1.0.0" => "1.0.0"
 * Example: "myregistryhost:5000/fedora/httpd:version1.0" => "version1.0"
 * @link https://docs.docker.com/reference/cli/docker/image/tag/
 */
export function extractImageTag(dockerImage: string | null) {
	if (!dockerImage || typeof dockerImage !== "string") {
		return null;
	}

	const lastColonIndex = dockerImage.lastIndexOf(":");
	if (lastColonIndex === -1) {
		return "latest";
	}

	const afterColon = dockerImage.substring(lastColonIndex + 1);
	const isPortWithPath = /^\d{1,5}\//.test(afterColon);

	if (isPortWithPath) {
		return "latest";
	}

	return afterColon;
}

/**
 * Extract the image name (without tag) from webhook request
 * @link https://docs.docker.com/docker-hub/webhooks/#example-webhook-payload
 * @link https://docs.github.com/en/webhooks/webhook-events-and-payloads#registry_package
 */
export const extractImageNameFromRequest = (
	headers: any,
	body: any,
): string | null => {
	// GitHub Packages: registry_package events (container registry)
	const packageVersion = getPackageVersion(headers, body);
	if (packageVersion?.package_url) {
		const packageUrl = packageVersion.package_url;
		// Remove tag if present (everything after the last colon)
		if (packageUrl.includes(":")) {
			const lastColonIndex = packageUrl.lastIndexOf(":");
			// Check if it's a port number (like registry:5000/image)
			const afterColon = packageUrl.substring(lastColonIndex + 1);
			const isPortNumber = /^\d{1,5}$/.test(afterColon);
			if (isPortNumber) {
				return packageUrl;
			}
			return packageUrl.substring(0, lastColonIndex);
		}
		return packageUrl;
	}

	// Docker Hub
	if (headers["user-agent"]?.includes("Go-http-client")) {
		if (body.repository) {
			const repoName = body.repository.repo_name;
			return `${repoName}`;
		}
	}
	return null;
};

/**
 * @link https://docs.docker.com/docker-hub/webhooks/#example-webhook-payload
 * @link https://docs.github.com/en/webhooks/webhook-events-and-payloads#registry_package
 */
export const extractImageTagFromRequest = (
	headers: any,
	body: any,
): string | null => {
	// GitHub Packages: registry_package events (container registry)
	const packageVersion = getPackageVersion(headers, body);
	if (packageVersion) {
		// Try to get tag from container_metadata first (most reliable)
		// Only use it if it's not empty and not the same as the version (digest)
		const tagName = packageVersion.container_metadata?.tag?.name?.trim() || "";
		if (
			tagName &&
			tagName !== packageVersion.version &&
			!tagName.startsWith("sha256:")
		) {
			return tagName;
		}
		// Fallback: extract tag from package_url (e.g., "ghcr.io/owner/repo:tag")
		if (packageVersion.package_url) {
			const packageUrl = packageVersion.package_url;
			// Handle case where package_url ends with colon (no tag)
			if (packageUrl.endsWith(":")) {
				return null;
			}
			const tagMatch = packageUrl.match(/:([^:]+)$/);
			if (tagMatch?.[1]?.trim()) {
				return tagMatch[1].trim();
			}
		}
	}

	// Docker Hub
	if (headers["user-agent"]?.includes("Go-http-client")) {
		if (body.push_data && body.repository) {
			return body.push_data.tag;
		}
	}
	return null;
};

export const extractCommitMessage = (headers: any, body: any) => {
	// GitHub Packages: registry_package events (container tags)
	const githubEvent = headers["x-github-event"];
	if (githubEvent === "registry_package") {
		const packageVersion = getPackageVersion(headers, body);
		if (packageVersion) {
			if (packageVersion.package_url) {
				return `Docker GHCR image pushed: ${packageVersion.package_url}`;
			}
			return "Docker GHCR image pushed";
		}
		// If package_version is missing, fall through to default behavior
	}
	// GitHub
	if (headers["x-github-event"]) {
		return body.head_commit ? body.head_commit.message : "NEW COMMIT";
	}

	// GitLab
	if (headers["x-gitlab-event"]) {
		return body.commits && body.commits.length > 0
			? body.commits[0].message
			: "NEW COMMIT";
	}

	// Bitbucket
	if (headers["x-event-key"]?.includes("repo:push")) {
		return body.push.changes && body.push.changes.length > 0
			? body.push.changes[0].new.target.message
			: "NEW COMMIT";
	}

	// Gitea
	if (headers["x-gitea-event"]) {
		return body.commits && body.commits.length > 0
			? body.commits[0].message
			: "NEW COMMIT";
	}

	// Soft Serve
	if (headers["x-softserve-event"]) {
		return body.commits && body.commits.length > 0
			? body.commits[0].message
			: "NEW COMMIT";
	}

	if (headers["user-agent"]?.includes("Go-http-client")) {
		if (body.push_data && body.repository) {
			return `DockerHub image pushed: ${body.repository.repo_name}:${body.push_data.tag} by ${body.push_data.pusher}`;
		}
	}

	return "NEW CHANGES";
};

export const extractHash = (headers: any, body: any) => {
	// GitHub
	if (headers["x-github-event"]) {
		return body.head_commit ? body.head_commit.id : "";
	}

	// GitLab
	if (headers["x-gitlab-event"]) {
		return (
			body.checkout_sha ||
			(body.commits && body.commits.length > 0
				? body.commits[0].id
				: "NEW COMMIT")
		);
	}

	// Bitbucket
	if (headers["x-event-key"]?.includes("repo:push")) {
		return body.push.changes && body.push.changes.length > 0
			? body.push.changes[0].new.target.hash
			: "NEW COMMIT";
	}

	// Gitea
	if (headers["x-gitea-event"]) {
		return body.after || "NEW COMMIT";
	}

	// Soft Serve
	if (headers["x-softserve-event"]) {
		return body.after || "NEW COMMIT";
	}

	return "";
};

export const extractBranchName = (headers: any, body: any) => {
	if (headers["x-github-event"] || headers["x-gitea-event"]) {
		if (typeof body?.ref !== "string") return null;
		return body.ref.startsWith("refs/heads/")
			? body.ref.slice("refs/heads/".length)
			: null;
	}

	if (
		headers["x-gitlab-event"] ||
		headers["x-softserve-event"]?.includes("push")
	) {
		if (typeof body?.ref !== "string") return null;
		return body.ref.startsWith("refs/heads/")
			? body.ref.slice("refs/heads/".length)
			: null;
	}

	if (headers["x-event-key"]?.includes("repo:push")) {
		const change = body?.push?.changes?.[0];
		if (change?.new?.type === "tag") return null;
		return change?.new?.name ?? null;
	}

	return null;
};

export const getProviderByHeader = (headers: any) => {
	if (headers["x-github-event"]) {
		return "github";
	}

	if (headers["x-gitea-event"]) {
		return "gitea";
	}

	if (headers["x-gitlab-event"]) {
		return "gitlab";
	}

	if (headers["x-event-key"]?.includes("repo:push")) {
		return "bitbucket";
	}

	if (headers["x-softserve-event"]) {
		return "soft-serve";
	}

	return null;
};

export const extractCommittedPaths = async (
	body: any,
	bitbucket: any,
	repository: string,
) => {
	const changes = body.push?.changes || [];

	const commitHashes = changes
		.map((change: any) => change.new?.target?.hash)
		.filter(Boolean);
	const committedPaths: string[] = [];
	const username =
		bitbucket?.bitbucketWorkspaceName || bitbucket?.bitbucketUsername || "";
	for (const commit of commitHashes) {
		const url = `https://api.bitbucket.org/2.0/repositories/${username}/${repository}/diffstat/${commit}`;
		try {
			const response = await fetch(url, {
				headers: getBitbucketHeaders(bitbucket!),
			});
			const data = await response.json();
			for (const value of data.values) {
				if (value?.new?.path) committedPaths.push(value.new.path);
			}
		} catch (error) {
			console.error(
				`Error fetching Bitbucket diffstat for commit ${commit}:`,
				error instanceof Error ? error.message : "Unknown error",
			);

			return [];
		}
	}

	return committedPaths;
};
