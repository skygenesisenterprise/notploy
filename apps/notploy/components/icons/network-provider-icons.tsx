import type { Icon as IconType } from "@phosphor-icons/react";
import { Cube, Lock, Network, Path, Plug, Shield } from "@phosphor-icons/react";

/**
 * Network providers have no single consistent brand mark, so each type gets a
 * semantic lucide glyph instead. WireGuard/Tailscale/OpenVPN read as encrypted
 * tunnels; Docker reads as container networking.
 */
const DockerNetworkIcon: IconType = Cube;
const WireguardNetworkIcon: IconType = Shield;
const TailscaleNetworkIcon: IconType = Path;
const OpenvpnNetworkIcon: IconType = Lock;
const CustomNetworkIcon: IconType = Plug;

/** Fallback used when a provider type has no dedicated glyph. */
export const DefaultNetworkProviderIcon = Network;

export const networkProviderIcons = {
	docker: DockerNetworkIcon,
	wireguard: WireguardNetworkIcon,
	tailscale: TailscaleNetworkIcon,
	openvpn: OpenvpnNetworkIcon,
	custom: CustomNetworkIcon,
} as const;

export type NetworkProviderIconKey = keyof typeof networkProviderIcons;
