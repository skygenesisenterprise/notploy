/**
 * Settings keys exposed by `/notploy-admin config`.
 *
 * Kept separate from the handlers so the command definition and the validation
 * cannot drift: the same list drives the choices and is imported by the handler.
 */
export const CONFIG_KEYS_FOR_COMMAND = Object.freeze([
	"locale",
	"supportCategoryId",
	"supportLogChannelId",
	"staffRoleIds",
	"maintainerRoleIds",
	"announcementChannelId",
	"githubChannelId",
	"statusChannelId",
	"approvedRepositories",
	"releaseChannels",
	"releaseMentionRoleId",
	"ticketLimit",
	"ticketRetentionDays",
	"notificationsEnabled",
	"releaseNotificationsEnabled",
	"statusNotificationsEnabled",
	"enabledModules",
]);
