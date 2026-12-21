import type { ConfigurationPorts } from "../configuration/index.js";
import type { RotationPorts } from "../rotation/index.js";

export interface Maintenance {
    readonly rotation: RotationPorts;
    readonly configuration: ConfigurationPorts;
    readonly now: () => Date;
}
