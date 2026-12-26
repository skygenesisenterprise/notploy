import { getImageConfig, getImages, removeImage } from "@notploy/server";
import { z } from "zod";
import { audit } from "@/server/api/utils/audit";
import { assertDockerServerTarget } from "../utils/docker-authorization";
import { createTRPCRouter, withPermission } from "../trpc";

export const dockerImageRouter = createTRPCRouter({
	getImages: withPermission("docker", "read")
		.input(
			z.object({
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);
			return await getImages(input.serverId);
		}),

	getImageConfig: withPermission("docker", "read")
		.input(
			z.object({
				imageRef: z.string().min(1),
				serverId: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);
			return await getImageConfig(input.imageRef, input.serverId);
		}),

	removeImage: withPermission("docker", "read")
		.input(
			z.object({
				repository: z.string(),
				tag: z.string(),
				id: z.string().min(1),
				force: z.boolean().optional(),
				serverId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await assertDockerServerTarget(ctx, input.serverId);
			await removeImage(
				{
					repository: input.repository,
					tag: input.tag,
					id: input.id,
					force: input.force,
				},
				input.serverId,
			);
			await audit(ctx, {
				action: "delete",
				resourceType: "docker",
				resourceId: input.id,
				resourceName:
					input.repository !== "<none>" && input.tag !== "<none>"
						? `${input.repository}:${input.tag}`
						: input.id,
			});
		}),
});
