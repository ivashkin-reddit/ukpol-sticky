// Access owns who can manage posts and threads. The Reddit listing is supplied through the request port.
export { authoriseManager } from "./authoriseManager.js";
export type { AccessPorts } from "./ports.js";
export type { Caller, Moderator, NotAModerator, ManagerCheck } from "./domain/permissions.js";
