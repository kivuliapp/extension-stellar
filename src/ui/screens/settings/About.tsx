/**
 * About (SET-13): the mark, build identity, and outbound resource links.
 */

import { KivuliMark } from "../../components";
import { useSession } from "../../state/provider";
import { openExternal } from "../../lib/external";
import { APP_VERSION, PageHeader, SettingRow } from "./shared";

export function AboutPage({ onBack }: { onBack: () => void }) {
  const pushToast = useSession((s) => s.pushToast);
  const external = (url: string) => {
    if (!openExternal(url)) pushToast("error", "Couldn't open that link");
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="About" onBack={onBack} />
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <div className="flex flex-col items-center gap-3 pt-8 pb-5 text-center">
          <KivuliMark size={56} />
          <div>
            <p className="text-heading text-content m-0">Kivuli</p>
            <p className="text-caption text-content-faint m-0 mt-1">
              Version {APP_VERSION}
            </p>
          </div>
        </div>

        <SettingRow
          title="GitHub"
          external
          onPress={() => external("https://github.com/kivuliapp/extension")}
        />
        <SettingRow
          title="Documentation"
          external
          onPress={() => external("https://kivuli.xyz")}
        />
        <SettingRow
          title="Open-source licenses"
          external
          onPress={() => external("https://github.com/kivuliapp/extension/blob/main/LICENSE")}
        />
      </div>
    </div>
  );
}
