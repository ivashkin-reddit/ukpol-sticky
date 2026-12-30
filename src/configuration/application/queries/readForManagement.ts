import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ConfigurationPorts } from "../../ports.js";
/** Preserve the version and distinguish an uninitialised list from a list that cannot be edited. */
type EditableList =
    | Readonly<{ kind: "unreadable" }>
    | Readonly<{ kind: "absent" | "readable"; configs: readonly ThreadConfig[]; listFingerprint: string }>;

export async function readForManagement(
    ports: Readonly<{ threadConfigStore: Pick<ConfigurationPorts["threadConfigStore"], "read"> }>,
): Promise<EditableList> {
    const { list, listFingerprint } = await ports.threadConfigStore.read();
    if (list.kind === "unreadable") {
        return { kind: "unreadable" };
    }
    return { kind: list.kind, configs: list.kind === "readable" ? list.configs : [], listFingerprint };
}
