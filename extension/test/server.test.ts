import { describe, expect, it } from "vitest";
import { isLocalNetworkHost, normalizeServerAddress, ServerAddressError, serverDisplayName } from "../lib/server";

describe("normalizeServerAddress", () => {
	it.each([
		["timehex.net", "https://timehex.net"],
		["  https://TimeHex.net/  ", "https://timehex.net"],
		["https://example.com/timehex///?x=1#y", "https://example.com/timehex"],
		["https://user:pass@example.com", "https://example.com"],
		["timehex.example.com:8443", "https://timehex.example.com:8443"],
		["http://192.168.1.10:3000", "http://192.168.1.10:3000"],
		["http://localhost:3000", "http://localhost:3000"],
		["http://nas:3000", "http://nas:3000"],
		["http://timehex.local", "http://timehex.local"],
		["http://[::1]:3000", "http://[::1]:3000"],
	])("reads %j as %s", (input, expected) => {
		expect(normalizeServerAddress(input)).toBe(expected);
	});

	it.each([
		["", "Enter"],
		["ftp://example.com", "ftp://"],
		["http://example.com", "local network"],
		["http://8.8.8.8", "local network"],
		// Every other spelling of a public IPv4 address is still public.
		["http://134744072", "local network"],
		["http://0x8080808", "local network"],
		["http://[2001:db8::1]", "local network"],
		["https://exa mple.com", "server address"],
	])("refuses %j", (input, message) => {
		expect(() => normalizeServerAddress(input)).toThrow(ServerAddressError);
		expect(() => normalizeServerAddress(input)).toThrow(message);
	});
});

describe("isLocalNetworkHost", () => {
	it.each(["10.0.0.1", "172.16.5.4", "192.168.0.2", "127.0.0.1", "100.100.1.1", "fd00::1", "fe80::1", "[::ffff:a00:1]"])("treats %s as local", (host) => {
		expect(isLocalNetworkHost(host)).toBe(true);
	});

	it.each(["172.32.0.1", "8.8.8.8", "example.com", "[::ffff:808:808]", "2001:db8::1"])("treats %s as public", (host) => {
		expect(isLocalNetworkHost(host)).toBe(false);
	});
});

describe("serverDisplayName", () => {
	it("hides https and spells out http", () => {
		expect(serverDisplayName("https://timehex.net")).toBe("timehex.net");
		expect(serverDisplayName("https://example.com/timehex")).toBe("example.com/timehex");
		expect(serverDisplayName("http://192.168.1.10:3000")).toBe("http://192.168.1.10:3000");
	});
});
