/**
 * Help & support (SET-14): outbound links plus the one line of anti-scam
 * armor, verbatim.
 *
 * Every row points at the one contact page. Support mail and the GitHub issue
 * tracker both dead-ended for beta testers (the repo is private, so the issues
 * URL 404s); the contact page is the single destination that is actually
 * staffed, and it can route from there.
 */

import { useSession } from "../../state/provider";
import { openExternal } from "../../lib/external";
import { PageHeader, SettingRow } from "./shared";

/** The one staffed destination for help, support mail, and bug reports. */
export const CONTACT_URL = "https://kivuli.xyz/contact";

export function HelpPage({ onBack }: { onBack: () => void }) {
  const pushToast = useSession((s) => s.pushToast);
  const external = (url: string) => {
    if (!openExternal(url)) pushToast("error", "Couldn't open that link");
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Help & support" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <SettingRow title="Help center" external onPress={() => external(CONTACT_URL)} />
        <SettingRow title="Contact support" external onPress={() => external(CONTACT_URL)} />
        <SettingRow title="Report a bug" external onPress={() => external(CONTACT_URL)} />
        <p className="text-body-sm text-warning m-0 px-4 pt-2">
          Support will never ask for your passcode, and never ask you to "verify" anything.
        </p>
      </div>
    </div>
  );
}
