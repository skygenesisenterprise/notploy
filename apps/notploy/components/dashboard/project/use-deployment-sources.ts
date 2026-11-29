import { api } from "@/utils/api";

/**
 * Sources available when creating a service from the environment page.
 *
 * A source is either the local Notploy instance or a validated VPS
 * (`serverType: "deploy"`, active, SSH-connected and provisioned). The source
 * is chosen inside each "Create Service" dialog, never on the environment
 * page itself.
 */
export const useDeploymentSources = () => {
	const utils = api.useUtils();
	const { data: isCloud } = api.settings.isCloud.useQuery();
	const { data: webServerSettings } =
		api.settings.getWebServerSettings.useQuery();
	const { data: servers } = api.server.withSSHKey.useQuery();

	// `withSSHKey` filters on deploy role + SSH key, but inactive servers can
	// still be returned in self-hosted mode. An inactive VPS is not a usable
	// source, so hide it from every Create Service dialog.
	const activeServers = (servers ?? []).filter(
		(server) => server.serverStatus === "active",
	);

	const showLocalOption = !isCloud && !webServerSettings?.remoteServersOnly;

	const validate = async (serverId?: string | null) => {
		if (!serverId || serverId === "notploy") return;

		const validation = await utils.server.validate.fetch({ serverId });
		if (!validation.docker?.enabled) {
			throw new Error(
				"Docker is not installed on this server. Run 'Setup Server' first.",
			);
		}
		if (!validation.isMainDirectoryInstalled) {
			throw new Error(
				"The Notploy directory is missing on this server. Run 'Setup Server' first.",
			);
		}
	};

	return {
		isCloud: !!isCloud,
		servers: activeServers,
		showLocalOption,
		validate,
	};
};
