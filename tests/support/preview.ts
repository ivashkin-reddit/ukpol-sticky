import type { Delivery, HarnessWorld } from "./harnessWorld.js";

function member(value: unknown, name: string): unknown {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }
    return Object.entries(value).find(([key]: readonly [string, unknown]): boolean => key === name)?.[1];
}
export function previewToken(response: unknown): string {
    const form = member(member(response, "showForm"), "form");
    const first = member(member(form, "fields"), "0");
    const value = member(member(first, "defaultValue"), "0");
    if (member(first, "name") !== "review" || typeof value !== "string") {
        throw new Error("Expected a review before starting");
    }
    return value;
}
export async function confirmStart(
    world: Pick<HarnessWorld, "deliver">,
    route: string,
    body: Readonly<Record<string, unknown>>,
): Promise<Delivery> {
    const shown = await world.deliver(route, body);
    return await world.deliver(route, { ...body, review: [previewToken(shown.body)] });
}
