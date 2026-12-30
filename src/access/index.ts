// Access owns who can manage posts and threads. The Reddit listing is supplied through the request port.
export { authoriseManager } from "./application/authoriseManager.js";
export type { AccessPorts } from "./ports.js";
export type { Caller } from "./domain/permissions.js";
