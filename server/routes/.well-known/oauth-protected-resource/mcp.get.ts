// RFC 9728 §3.1 puts the resource's path after the well-known part, and that
// is where a client looks that was given only the address of `/mcp`.
export default defineEventHandler((event) => protectedResourceMetadata(event));
