import {
	getControlPlaneRuntimeStatus,
	toPublicControlPlaneHealth,
} from "@notploy/server/services/control-plane-runtime";
import type { NextApiRequest, NextApiResponse } from "next";

/**
 * Public healthcheck endpoint. It only exposes availability, readiness and
 * the global status. Component names, internal hosts, diagnostics and error
 * messages stay in authenticated administrative endpoints and secure logs.
 *
 * - Liveness (`/api/health`) answers 200 while the process serves HTTP.
 * - Readiness (`/api/health?ready=1`) answers 503 until the API and every
 *   critical component have finished initialization, or when one failed.
 *   Optional component failures report a degraded state with HTTP 200.
 */
export default async function handler(
	req: NextApiRequest,
	res: NextApiResponse,
) {
	const runtime = getControlPlaneRuntimeStatus();
	const health = toPublicControlPlaneHealth(runtime);
	res.setHeader("Cache-Control", "no-store");
	if (req.query?.ready === "1") {
		return res
			.status(runtime.ready ? 200 : 503)
			.json({ ...health, ok: runtime.ready });
	}
	return res.status(200).json({ ...health, ok: true });
}
