import {
	getWebServerSettings,
	isManagedCloud,
	setupWebMonitoring,
	updateWebServerSettings,
} from "@notploy/server";
import { toWebServerSettingsDto } from "@notploy/server/services/web-server-settings";
import { TRPCError } from "@trpc/server";
import { apiUpdateWebServerMonitoring } from "@/server/db/schema";
import { createTRPCRouter, instanceAdminProcedure } from "../trpc";

export const adminRouter = createTRPCRouter({
	// Global instance monitoring: instance administrator only.
	setupMonitoring: instanceAdminProcedure
		.input(apiUpdateWebServerMonitoring)
		.mutation(async ({ input }) => {
			if (isManagedCloud()) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message: "Feature disabled on cloud",
				});
			}

			// Never overwrite a configured token with an empty value: the client
			// only receives a `monitoringTokenConfigured` boolean, so an empty
			// submission keeps the existing secret until a new token is entered.
			const current = await getWebServerSettings();
			const submittedToken = input.metricsConfig.server.token.trim();
			const token = submittedToken || current?.metricsConfig?.server?.token || "";

			await updateWebServerSettings({
				metricsConfig: {
					server: {
						type: "Notploy",
						refreshRate: input.metricsConfig.server.refreshRate,
						port: input.metricsConfig.server.port,
						token,
						cronJob: input.metricsConfig.server.cronJob,
						urlCallback: input.metricsConfig.server.urlCallback,
						retentionDays: input.metricsConfig.server.retentionDays,
						thresholds: {
							cpu: input.metricsConfig.server.thresholds.cpu,
							memory: input.metricsConfig.server.thresholds.memory,
						},
					},
					containers: {
						refreshRate: input.metricsConfig.containers.refreshRate,
						services: {
							include: input.metricsConfig.containers.services.include || [],
							exclude: input.metricsConfig.containers.services.exclude || [],
						},
					},
				},
			});

			await setupWebMonitoring();
			return toWebServerSettingsDto(await getWebServerSettings());
		}),
});
