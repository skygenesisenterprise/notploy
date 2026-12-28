import { IS_CLOUD, shouldDeploy } from "@notploy/server";
import { db } from "@notploy/server/db";
import { eq } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";
import { compose } from "@/server/db/schema";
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
import {
	extractBranchName,
	extractCommitMessage,
	extractCommittedPaths,
	extractHash,
	logWebhookError,
} from "../[refreshToken]";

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
		const composeResult = await db.query.compose.findFirst({
			where: eq(compose.refreshToken, refreshToken as string),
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

		if (!composeResult) {
			sendWebhookError(res, 404, "NOT_FOUND", "Compose Not Found");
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
				? (composeResult.github?.githubWebhookSecret ?? null)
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

		if (!composeResult.autoDeploy) {
			sendWebhookSkipped(
				res,
				"AUTO_DEPLOY_DISABLED",
				"Automatic deployments are disabled for this compose",
			);
			return;
		}

		const sourceType = composeResult.sourceType;
		const expectedProvider =
			sourceType === "github" || sourceType === "gitlab"
				? sourceType
				: sourceType === "bitbucket" || sourceType === "gitea"
					? sourceType
					: sourceType === "git"
						? "git"
						: null;

		if (expectedProvider) {
			if (!provider) {
				sendWebhookError(
					res,
					400,
					"MISSING_PROVIDER_HEADER",
					"Missing or unsupported webhook provider header",
				);
				return;
			}
			if (expectedProvider !== "git" && provider !== expectedProvider) {
				sendWebhookError(
					res,
					400,
					"INVALID_PROVIDER",
					"Webhook provider does not match compose source",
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
				sendWebhookSkipped(
					res,
					"BRANCH_DELETED",
					"Branch deletion ignored",
				);
				return;
			}

			if (isTagRef(body)) {
				if (composeResult.triggerType !== "tag") {
					sendWebhookSkipped(
						res,
						"TAG_NOT_ENABLED",
						"Tag pushes are not enabled for this compose",
					);
					return;
				}
			} else {
				const branchName = extractBranchName(headers, body);
				const expectedBranch =
					sourceType === "github"
						? composeResult.branch
						: sourceType === "gitlab"
							? composeResult.gitlabBranch
							: sourceType === "bitbucket"
								? composeResult.bitbucketBranch
								: sourceType === "gitea"
									? composeResult.giteaBranch
									: composeResult.customGitBranch;
				if (!branchName || branchName !== expectedBranch) {
					sendWebhookSkipped(
						res,
						"BRANCH_MISMATCH",
						"Webhook branch does not match configured branch",
					);
					return;
				}
			}
		}

		if (sourceType !== "raw") {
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
				composeResult.watchPaths &&
				composeResult.watchPaths.length > 0
			) {
				committedPaths = await extractCommittedPaths(
					body,
					composeResult.bitbucket,
					composeResult.bitbucketRepositorySlug ||
						composeResult.bitbucketRepository ||
						"",
				);
			}

			const shouldDeployPaths = shouldDeploy(
				composeResult.watchPaths,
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

		const deploymentTitle = extractCommitMessage(headers, body);
		const deploymentHash = extractHash(headers, body);

		const deliveryId = getWebhookDeliveryId(headers);
		const deliveryProvider = provider ?? "raw";
		const resourceId = composeResult.composeId as string;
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
				composeId: resourceId,
				titleLog: deploymentTitle,
				type: "deploy",
				applicationType: "compose",
				descriptionLog: `Hash: ${deploymentHash}`,
				server: !!composeResult.serverId,
			};

			if (IS_CLOUD && composeResult.serverId) {
				jobData.serverId = composeResult.serverId;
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
			logWebhookError("Error deploying Compose:", error);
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
				"Error deploying Compose",
			);
			return;
		}

		sendWebhookQueued(res);
	} catch (error) {
		logWebhookError("Error deploying Compose:", error);
		sendWebhookError(res, 500, "INTERNAL_ERROR", "Error deploying Compose");
	}
}
