/**
 * UiProvider — mounts a WalletService (mock by default) plus a per-provider zustand
 * session store. Instance-scoped on purpose: Storybook mounts many isolated providers.
 *
 * Screens consume via useServices() (imperative calls) and useSession() (shared state:
 * vault gate, accounts, selection, networks, settings, toasts).
 */

import React, { createContext, useContext, useEffect, useRef } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import { createMockService, type MockOptions } from "../services/mock";
import { errorMessage } from "../lib/errors";
import type {
  Account,
  Network,
  PendingApproval,
  UiSettings,
  VaultStatus,
  WalletCapabilities,
  WalletService,
} from "../services/types";

export type ToastKind = "success" | "error" | "info" | "warning";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

export interface SessionState {
  vault: VaultStatus | null;
  bootError: string | null;
  accounts: Account[];
  /** True once listAccounts has SUCCEEDED at least once — [] then means genuinely
   *  no wallets (normal for a fresh wallet on the real bridge), not still-loading. */
  accountsLoaded: boolean;
  capabilities: WalletCapabilities | null;
  selectedAccountId: string | null;
  networks: Network[];
  activeNetworkId: string | null;
  settings: UiSettings | null;
  approvals: PendingApproval[];
  toasts: ToastItem[];

  selectedAccount: () => Account | null;
  boot: () => Promise<void>;
  refresh: () => Promise<void>;
  unlock: (password: string) => Promise<void>;
  lock: () => Promise<void>;
  selectAccount: (id: string) => void;
  setActiveNetwork: (id: string) => Promise<void>;
  saveSettings: (patch: Partial<UiSettings>) => Promise<void>;
  pushToast: (kind: ToastKind, title: string, message?: string) => void;
  dismissToast: (id: number) => void;
}

function createSessionStore(service: WalletService) {
  let toastSeq = 0;

  const store = createStore<SessionState>((set, get) => ({
    vault: null,
    bootError: null,
    accounts: [],
    accountsLoaded: false,
    capabilities: null,
    selectedAccountId: null,
    networks: [],
    activeNetworkId: null,
    settings: null,
    approvals: [],
    toasts: [],

    selectedAccount: () => {
      const { accounts, selectedAccountId } = get();
      return accounts.find((a) => a.id === selectedAccountId) ?? accounts[0] ?? null;
    },

    boot: async () => {
      try {
        const [vault, capabilities] = await Promise.all([
          service.getVaultStatus(),
          service.capabilities().catch(() => null),
        ]);
        set({ vault, capabilities, bootError: null });
        if (vault.unlocked) await get().refresh();
        else {
          const settings = await service.getSettings().catch(() => null);
          set({ settings });
        }
      } catch (err) {
        set({ bootError: errorMessage(err, "Failed to start.") });
      }
    },

    refresh: async () => {
      const vault = await service.getVaultStatus().catch(() => get().vault);
      set(vault ? { vault } : {});
      if (!vault?.unlocked) return;
      let accountsLoaded = get().accountsLoaded;
      const [accounts, networks, activeNetworkId, settings, approvals] = await Promise.all([
        service.listAccounts().then(
          (list) => {
            accountsLoaded = true;
            return list;
          },
          () => get().accounts,
        ),
        service.listNetworks().catch(() => get().networks),
        service.getActiveNetworkId().catch(() => get().activeNetworkId),
        service.getSettings().catch(() => get().settings),
        service.listApprovals().catch(() => get().approvals),
      ]);
      set({
        accounts,
        accountsLoaded,
        networks,
        activeNetworkId,
        settings,
        approvals,
        selectedAccountId: get().selectedAccountId ?? accounts[0]?.id ?? null,
      });
    },

    unlock: async (password) => {
      await service.unlock(password);
      await get().refresh();
    },

    lock: async () => {
      // Keep selectedAccountId: lock is a pause, not a reset — unlock must restore
      // the same acting identity (refresh() re-validates it against the account list).
      await service.lock();
      set({ vault: await service.getVaultStatus() });
    },

    selectAccount: (id) => set({ selectedAccountId: id }),

    setActiveNetwork: async (id) => {
      await service.setActiveNetwork(id);
      set({ activeNetworkId: id });
    },

    saveSettings: async (patch) => {
      const settings = await service.updateSettings(patch);
      set({ settings });
    },

    pushToast: (kind, title, message) => {
      const id = ++toastSeq;
      set({ toasts: [...get().toasts.slice(-2), { id, kind, title, message }] });
      // Errors persist until explicitly dismissed (they carry a dismiss button);
      // auto-dismissing them races slow readers and magnifier users.
      if (kind !== "error") setTimeout(() => get().dismissToast(id), 4000);
    },

    dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  }));

  return store;
}

interface UiContextValue {
  service: WalletService;
  store: StoreApi<SessionState>;
}

const UiContext = createContext<UiContextValue | null>(null);

export interface UiProviderProps extends MockOptions {
  /** Inject a service (real bridge later, custom mock in stories); defaults to a fresh mock. */
  service?: WalletService;
  /** Let this provider drive `data-theme` on <html> — the app shell only, never stories. */
  applyTheme?: boolean;
  /** Skip the automatic boot() — stories that want a pristine un-booted state. */
  deferBoot?: boolean;
  children: React.ReactNode;
}

export function UiProvider({
  service,
  applyTheme = false,
  deferBoot = false,
  children,
  ...mockOptions
}: UiProviderProps) {
  const ref = useRef<UiContextValue | null>(null);
  if (!ref.current) {
    const svc = service ?? createMockService(mockOptions);
    ref.current = { service: svc, store: createSessionStore(svc) };
  }

  // Theme stamping lives in an effect so the matchMedia listener + store
  // subscription are removed on unmount (Storybook/HMR remount providers freely).
  useEffect(() => {
    if (!applyTheme) return;
    const { store } = ref.current!;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const theme = store.getState().settings?.theme ?? "dark";
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "light" : "dark") : theme;
    };
    const unsubscribe = store.subscribe(apply);
    media.addEventListener("change", apply);
    apply();
    return () => {
      unsubscribe();
      media.removeEventListener("change", apply);
    };
  }, [applyTheme]);

  useEffect(() => {
    const { service: svc, store } = ref.current!;
    if (!deferBoot) void store.getState().boot();
    // Coarse invalidation: any backend-side change → refresh session state.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = svc.on("changed", () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void store.getState().refresh(), 60);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [deferBoot]);

  return <UiContext.Provider value={ref.current}>{children}</UiContext.Provider>;
}

export function useServices(): WalletService {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useServices must be used inside <UiProvider>");
  return ctx.service;
}

export function useSession<T>(selector: (s: SessionState) => T): T {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useSession must be used inside <UiProvider>");
  return useStore(ctx.store, selector);
}

/** Escape hatch for effects that need the store imperatively (e.g. toasts in callbacks). */
export function useSessionStore(): StoreApi<SessionState> {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useSessionStore must be used inside <UiProvider>");
  return ctx.store;
}
