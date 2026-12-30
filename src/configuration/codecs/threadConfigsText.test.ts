import { describe, expect, it } from "vitest";
import { VALID_CONFIG_PAGE } from "../../../tests/support/fakeConfigurationPorts.js";
import { readThreadConfigsText } from "./threadConfigsText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ALIASES_REFUSED = {
    kind: "invalid",
    problem: { kind: "invalidYaml", errors: ["Anchors and aliases (& and *) are not allowed."] },
};

describe(readThreadConfigsText, (): void => {
    it("accepts a valid text's thread configs, dropping empty documents", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readThreadConfigsText(`---\n${VALID_CONFIG_PAGE}\n---\n`)).toStrictEqual({
            kind: "valid",
            configs: [
                {
                    name: "daily-thread",
                    enabled: true,
                    title: "Daily thread",
                    frequency: "daily",
                    postTime: "12:30",
                    sticky: true,
                    maxComments: 200,
                    body: "Hello world\n",
                },
            ],
        });
    });

    it.for(["false", "0", "''", '""', "null", "~", "!!null", "!!str", "|\n", ".nan", "[]"])(
        "refuses the whole list when document two is %j",
        TEST_OPTIONS,
        (value: string): void => {
            expect.assertions(1);

            expect(readThreadConfigsText(`${VALID_CONFIG_PAGE}\n---\n${value}\n---\n`)).toStrictEqual({
                kind: "invalid",
                problem: {
                    kind: "invalidSchema",
                    errors: "Document 2 must contain one thread config with named fields",
                },
            });
        },
    );

    it(
        "keeps false, blank text and unset fields inside a config while ignoring blank documents",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            const text = [
                "--- # blank",
                "---",
                "name: example",
                "enabled: false",
                "title: Example",
                "body: ''",
                "maxComments: 1",
                "sticky:",
                "---",
                "# blank too",
            ].join("\r\n");

            expect(readThreadConfigsText(text)).toStrictEqual({
                kind: "valid",
                configs: [
                    { name: "example", enabled: false, title: "Example", body: "", maxComments: 1, sticky: null },
                ],
            });
        },
    );

    it("reports invalid YAML as its own problem, with each error", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const read = readThreadConfigsText("name: [unclosed");

        expect(read.kind === "invalid" ? read.problem.kind : read.kind).toBe("invalidYaml");
    });

    it("reports a thread config's problem as the config checks find it", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const text = ["name: x", "enabled: true", "title: X", "frequency: daily", "maxComments: 10", "body: hi"].join(
            "\n",
        );

        expect(readThreadConfigsText(text)).toStrictEqual({
            kind: "invalid",
            problem: { kind: "incompleteSchedule", configName: "x" },
        });
    });

    it("refuses an alias to an anchor in an earlier document", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const text = [
            "name: a\nenabled: true\ntitle: A\nmaxComments: 1\nbody: &shared Hello",
            "name: b\nenabled: true\ntitle: B\nmaxComments: 1\nbody: *shared",
        ].join("\n---\n");

        expect(readThreadConfigsText(text)).toStrictEqual(ALIASES_REFUSED);
    });

    it.for<readonly [string, string]>([
        ["an anchor alone", "name: &n a\nenabled: true\ntitle: A\nmaxComments: 1\nbody: hi"],
        ["an alias within one document", "name: a\nenabled: true\ntitle: &t A\nmaxComments: 1\nbody: *t"],
        ["an anchored map", "&whole\nname: a\nenabled: true\ntitle: A\nmaxComments: 1\nbody: hi"],
        ["a merge key", "base: &b { enabled: true }\n<<: *b\nname: a\ntitle: A\nmaxComments: 1\nbody: hi"],
    ])("refuses %s", TEST_OPTIONS, ([, text]: readonly [string, string]): void => {
        expect.assertions(1);

        expect(readThreadConfigsText(text)).toStrictEqual(ALIASES_REFUSED);
    });

    it("reads & and * inside quoted and block text as text", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const text =
            'name: a\nenabled: true\ntitle: "Q&A *live*"\nmaxComments: 1\nbody: |\n  &not an anchor\n  *nor an alias\n';

        expect(readThreadConfigsText(text)).toStrictEqual({
            kind: "valid",
            configs: [
                {
                    name: "a",
                    enabled: true,
                    title: "Q&A *live*",
                    maxComments: 1,
                    body: "&not an anchor\n*nor an alias\n",
                },
            ],
        });
    });
});
