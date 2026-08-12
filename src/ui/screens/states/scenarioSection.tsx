/** Section: dev-only scenario / boot-state switching for the mock service. */

import { Card, Divider } from "../../components";
import { CopyableCode, Demo, Section } from "./shared";

const SCENARIO_PARAMS: { param: string; note: string }[] = [
  { param: "?scenario=slow", note: "Stretched latency: watch skeletons and button spinners." },
  { param: "?scenario=error", note: "Every call rejects with internal: quiet note + retry everywhere." },
  { param: "?scenario=offline", note: "Every call rejects with offline: the pattern above." },
  { param: "?scenario=empty", note: "A fresh account with nothing in it: every empty state." },
];

const VAULT_PARAMS: { param: string; note: string }[] = [
  { param: "?vault=locked", note: "Boot at the unlock screen. Mock passcode: password123." },
  { param: "?vault=uninitialized", note: "Fresh install: boots into sign-in with nothing on the device." },
  { param: "?vault=unactivated", note: "Signed in, but no device passcode set yet." },
];

const TRAPDOORS = [
  "Send an amount ending in 13: it fails at broadcast, exercising the failure path.",
  "The sign-in code 482019 verifies; any other code fails with calm copy.",
  "@jordan resolves privately; G addresses and meta-addresses resolve; other @handles return not-found.",
  "Sends confirm about four seconds after broadcast and refresh the session via the changed event.",
];

export function ScenarioSection() {
  return (
    <Section
      title="Scenarios"
      caption="The mock service replays every hard state on demand. Append these query params to the dev URL. They compose with each other and with ?frame=popup."
    >
      <Card className="p-3 flex flex-col gap-4">
        <Demo label="Behavior: ?scenario=">
          <ul className="m-0 p-0 list-none flex flex-col gap-2">
            {SCENARIO_PARAMS.map((entry) => (
              <li key={entry.param} className="flex flex-col gap-1">
                <CopyableCode value={entry.param} />
                <span className="text-caption text-content-faint px-1">{entry.note}</span>
              </li>
            ))}
          </ul>
        </Demo>
        <Divider />
        <Demo label="Boot state: ?vault=">
          <ul className="m-0 p-0 list-none flex flex-col gap-2">
            {VAULT_PARAMS.map((entry) => (
              <li key={entry.param} className="flex flex-col gap-1">
                <CopyableCode value={entry.param} />
                <span className="text-caption text-content-faint px-1">{entry.note}</span>
              </li>
            ))}
          </ul>
        </Demo>
        <Divider />
        <Demo label="Full example">
          <CopyableCode value="src/ui/index.html?frame=popup&scenario=slow&vault=locked" />
        </Demo>
        <Divider />
        <Demo label="Mock trapdoors worth knowing">
          <ul className="m-0 pl-4 flex flex-col gap-1">
            {TRAPDOORS.map((line) => (
              <li key={line} className="text-caption text-content-muted">
                {line}
              </li>
            ))}
          </ul>
        </Demo>
      </Card>
    </Section>
  );
}
