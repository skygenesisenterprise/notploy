import { getControlPlaneRuntimeStatus } from "@notploy/server/services/control-plane-runtime";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(
	req: NextApiRequest,
	res: NextApiResponse,
) {
	const runtime = getControlPlaneRuntimeStatus();
	// Liveness always answers 200 while the process serves HTTP. Readiness and
	// degraded state are reported explicitly; `?ready=1` returns 503 when a
	// critical component failed so orchestrators can distinguish the two.
	if (req.query?.ready === "1" && !runtime.ready) {
		return res.status(503).json({ ok: false, ...runtime });
	}
	return res.status(200).json({ ok: true, ...runtime });
}
