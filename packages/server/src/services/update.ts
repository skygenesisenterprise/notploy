/**
 * Backward-compatible public surface of the update service. The implementation
 * lives in `./update/` (version, channels, catalog, artifacts, policy,
 * preflight, operations, executor, recovery, legacy).
 */
export * from "./update/index";
