import {
	createWSClient,
	httpBatchLink,
	httpLink,
	splitLink,
	wsLink,
} from "@trpc/client";
import { createTRPCNext } from "@trpc/next";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import superjson from "superjson";
import { getApiWebSocketUrl } from "@/lib/ws-url";
import type { AppRouter } from "@/server/api/root";

const getBaseUrl = () => {
	if (typeof window !== "undefined") return "";
	return `http://localhost:${process.env.PORT ?? 3000}`;
};

const getWsUrl = () => {
	if (typeof window === "undefined") return null;

	return getApiWebSocketUrl("/drawer-logs");
};

let wsClientSingleton: ReturnType<typeof createWSClient> | null = null;

const getOrCreateWSClient = () => {
	if (typeof window === "undefined") return null;

	if (!wsClientSingleton) {
		wsClientSingleton = createWSClient({
			url: getWsUrl()!,
			lazy: { enabled: true, closeMs: 3000 },
			retryDelayMs: () => 3000,
		});
	}

	return wsClientSingleton;
};

const wsClient = getOrCreateWSClient();

/**
 * A batched query sends every input in the URL. The client proxies `/api/*` to
 * the API service, and a proxy rejects a URL above its own limit with a 400 or
 * 414 before tRPC ever sees it. Keeping batches short makes the proxy split
 * them into several requests instead of failing the whole screen.
 */
const MAX_BATCH_URL_LENGTH = 2000;

const links =
	typeof window !== "undefined"
		? [
				splitLink({
					condition: (op) => op.type === "subscription",
					true: wsLink({
						client: wsClient!,
						transformer: superjson,
					}),
					false: splitLink({
						condition: (op) => op.input instanceof FormData,
						true: httpLink({
							url: `${getBaseUrl()}/api/trpc`,
							transformer: superjson,
						}),
						false: httpBatchLink({
							url: `${getBaseUrl()}/api/trpc`,
							transformer: superjson,
							maxURLLength: MAX_BATCH_URL_LENGTH,
						}),
					}),
				}),
			]
		: [
				httpBatchLink({
					url: `${getBaseUrl()}/api/trpc`,
					transformer: superjson,
					maxURLLength: MAX_BATCH_URL_LENGTH,
				}),
			];

/**
 * A 4xx answer is final: the input is invalid, the caller is not allowed, or the
 * row does not exist. Repeating it three times only floods the proxy, which is
 * what the dashboard logs showed. Network and 5xx failures get one retry.
 */
const shouldRetryQuery = (failureCount: number, error: unknown) => {
	const httpStatus = (error as { data?: { httpStatus?: number } })?.data
		?.httpStatus;
	if (httpStatus && httpStatus >= 400 && httpStatus < 500) return false;
	return failureCount < 1;
};

export const api = createTRPCNext<AppRouter>({
	config() {
		return {
			links,
			queryClientConfig: {
				defaultOptions: {
					queries: { retry: shouldRetryQuery },
					mutations: { retry: false },
				},
			},
		};
	},
	ssr: false,
	transformer: superjson,
});

export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
