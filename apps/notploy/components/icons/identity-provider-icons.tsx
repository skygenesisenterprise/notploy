import type { Icon as IconType } from "@phosphor-icons/react";
import {
	Bank,
	Buildings,
	GithubLogo,
	Key,
	Network,
	ShieldCheck,
} from "@phosphor-icons/react";
import type { ProviderProtocol } from "@/components/proprietary/sso/sso-provider-meta";

/**
 * Icon shown for each identity provider protocol. Protocols share a generic
 * icon because Notploy addresses them by protocol, not by vendor.
 */
export const identityProviderIcons: Record<ProviderProtocol, IconType> = {
	oidc: Key,
	saml: Bank,
	ldap: Network,
	"active-directory": Buildings,
	oauth2: GithubLogo,
	custom: ShieldCheck,
};

export const identityProviderIcon = (protocol: string): IconType =>
	identityProviderIcons[protocol as ProviderProtocol] ?? ShieldCheck;
