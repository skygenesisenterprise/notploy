import { parseResolverServers } from "@notploy/server/utils/dns/resolution";
import { remoteWriteCapabilities } from "@notploy/server/utils/process/remote-sftp";
import { describe, expect, it } from "vitest";

describe("resolver parsing hardening", () => {
	it("keeps bracketed IPv6 with port for the Node resolver API", () => {
		expect(parseResolverServers("[::1]:8054")).toEqual(["[::1]:8054"]);
		expect(parseResolverServers("[2606:4700:4700::1111]:53")).toEqual(["[2606:4700:4700::1111]:53"]);
		expect(parseResolverServers("::1")).toEqual(["::1"]);
		expect(parseResolverServers("[::1]")).toEqual(["::1"]);
		expect(parseResolverServers("1.1.1.1:5353")).toEqual(["1.1.1.1:5353"]);
	});

	it("rejects invalid ports and syntax", () => {
		expect(parseResolverServers("1.1.1.1:0")).toBeNull();
		expect(parseResolverServers("1.1.1.1:70000")).toBeNull();
		expect(parseResolverServers("[::1]:99999")).toBeNull();
		expect(parseResolverServers("[::1")).toBeNull();
		expect(parseResolverServers("1.1.1.1,,8.8.8.8")).toBeNull();
	});
});

describe("remote SFTP capabilities", () => {
	it("detects advertised OpenSSH extensions", () => {
		expect(remoteWriteCapabilities({
			"posix-rename@openssh.com": "1",
			"hardlink@openssh.com": "1",
		})).toEqual({ posixRename: true, hardlink: true });
		expect(remoteWriteCapabilities({})).toEqual({ posixRename: false, hardlink: false });
		expect(remoteWriteCapabilities(undefined)).toEqual({ posixRename: false, hardlink: false });
	});
});
