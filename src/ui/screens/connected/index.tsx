/**
 * Connected sites (DAPP-09) — every origin the user has connected to, each with
 * the wallet Kivuli made just for it. Each row shows that wallet's ADDRESS:
 * it is the identity the site sees, and hiding it forced users into the site's
 * own UI just to learn which address to fund or look up. Revoking retires that
 * wallet; the footer is explicit that past approvals live on-chain and are
 * managed per token.
 */

import { useMemo, useState } from "react";
import { ArrowUpRight, Globe } from "lucide-react";
import {
  AddressText,
  Avatar,
  EmptyState,
  ListRow,
  SkeletonList,
  Spinner,
  StepHeader,
} from "../../components";
import { goBack } from "../../app/router";
import { hostFromOrigin } from "../../lib/format";
import { addressExplorerUrl, explorerName } from "../../lib/explorer";
import { openExternal } from "../../lib/external";
import { errorMessage } from "../../lib/errors";
import { useServices, useSession } from "../../state/provider";
import type { Account, ChainKey } from "../../services/types";

const CHAIN_LABEL: Record<ChainKey, string> = {
  stellar: "Stellar",
};

interface SiteEntry {
  origin: string;
  host: string;
  accounts: Account[];
}

const FOOTER_COPY =
  "Revoking retires the wallet Kivuli made for that site. It can’t undo past approvals. Manage those per token.";

function subtitleFor(entry: SiteEntry): string {
  const ephemeralOnly = entry.accounts.every((a) => a.kind === "dapp-ephemeral");
  const chains = [...new Set(entry.accounts.map((a) => CHAIN_LABEL[a.chain]))].join(" · ");
  return `${ephemeralOnly ? "One-time wallet" : "Its own wallet"} · ${chains}`;
}

export function ConnectedSites() {
  const service = useServices();
  const accounts = useSession((s) => s.accounts);
  const accountsLoaded = useSession((s) => s.accountsLoaded);
  const networks = useSession((s) => s.networks);
  const activeNetworkId = useSession((s) => s.activeNetworkId);
  const pushToast = useSession((s) => s.pushToast);
  const [pendingOrigin, setPendingOrigin] = useState<string | null>(null);

  // The ACTIVE network's explorer for the wallet's chain; first same-chain
  // network as fallback so the link never silently targets another chain.
  const explorerFor = (chain: ChainKey): string | undefined =>
    (
      networks.find((n) => n.id === activeNetworkId && n.chain === chain) ??
      networks.find((n) => n.chain === chain)
    )?.explorerUrl;

  const viewOnExplorer = (account: Account) => {
    const explorer = explorerFor(account.chain);
    const label = explorerName(account.chain, explorer);
    if (!openExternal(addressExplorerUrl(explorer, account.chain, account.address))) {
      pushToast("error", `Couldn’t open ${label}`, "The link didn’t look safe to open.");
    }
  };

  const sites = useMemo<SiteEntry[]>(() => {
    const byOrigin = new Map<string, SiteEntry>();
    for (const account of accounts) {
      if (!account.origin) continue;
      const entry = byOrigin.get(account.origin);
      if (entry) entry.accounts.push(account);
      else
        byOrigin.set(account.origin, {
          origin: account.origin,
          host: hostFromOrigin(account.origin),
          accounts: [account],
        });
    }
    return [...byOrigin.values()];
  }, [accounts]);

  const revoke = async (origin: string) => {
    if (pendingOrigin) return;
    setPendingOrigin(origin);
    try {
      await service.disconnectDapp(origin);
    } catch (err) {
      pushToast(
        "error",
        "Couldn’t revoke this site",
        errorMessage(err),
      );
    } finally {
      setPendingOrigin(null);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <StepHeader title="Connected sites" onBack={() => goBack()} />
      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-4">
        {!accountsLoaded ? (
          <SkeletonList rows={3} />
        ) : sites.length === 0 ? (
          <EmptyState
            icon={<Globe size={22} aria-hidden="true" />}
            title="No connected sites"
            body="When you connect to a site, Kivuli creates a wallet just for it. Those sites appear here."
          />
        ) : (
          <>
            <ul className="list-none m-0 p-0 flex flex-col">
              {sites.map((entry) => (
                <li key={entry.origin}>
                  <ListRow
                    leading={<Avatar address={entry.accounts[0].address} size={36} />}
                    title={<span translate="no">{entry.host}</span>}
                    subtitle={subtitleFor(entry)}
                    trailing={
                      <button
                        type="button"
                        onClick={() => void revoke(entry.origin)}
                        disabled={pendingOrigin !== null}
                        aria-label={`Revoke ${entry.host}`}
                        className="text-body text-danger px-1 underline-offset-2 hover:underline transition-colors duration-(--motion-fast) ease-standard disabled:opacity-45"
                      >
                        {pendingOrigin === entry.origin ? <Spinner size={14} /> : "Revoke"}
                      </button>
                    }
                  />
                  {/* Indented under the title (12px padding + 36px avatar + 12px gap). */}
                  <div className="flex items-center justify-between gap-3 pl-[60px] pr-3 pb-2 -mt-1">
                    <AddressText value={entry.accounts[0].address} />
                    <button
                      type="button"
                      onClick={() => viewOnExplorer(entry.accounts[0])}
                      className="inline-flex items-center gap-1 shrink-0 rounded-xs text-caption text-accent transition-colors duration-(--motion-fast) ease-standard hover:text-accent-hover"
                    >
                      View on {explorerName(entry.accounts[0].chain, explorerFor(entry.accounts[0].chain))}
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-body-sm text-content-muted m-0 px-3 pt-2">{FOOTER_COPY}</p>
          </>
        )}
      </div>
    </div>
  );
}
