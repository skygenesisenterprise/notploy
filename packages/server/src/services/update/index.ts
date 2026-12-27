/**
 * Public entry point of the Notploy Update Manager service.
 *
 * The update lifecycle is split by responsibility: version parsing, channel
 * selection, release catalog, artifact verification, installed version
 * discovery, policy/eligibility, preflight planning, persistent operations,
 * execution, recovery assessment and backward-compatible legacy exports.
 */
export * from "./artifacts";
export * from "./catalog";
export * from "./channels";
export * from "./dispatch";
export * from "./errors";
export * from "./executor";
export * from "./health";
export * from "./installed";
export * from "./legacy";
export * from "./operations";
export * from "./overview";
export * from "./policy";
export * from "./preflight";
export * from "./recovery";
export * from "./types";
export * from "./version";
