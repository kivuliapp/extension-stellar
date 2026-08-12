/**
 * Contacts (SET-07) — the local address book. Rows show the saved name over a
 * mono "name · address" line; tapping a row opens the full-page edit form
 * (SET-08), and the pinned bottom pill adds a new one. Names stay on this
 * device.
 */
import { useState } from "react";
import { Avatar, Button, SkeletonList } from "../../components";
import { goBack } from "../../app/router";
import type { AddressBookEntry, WalletService } from "../../services/types";
import { ContactForm } from "./ContactForm";
import { contactLine, LoadErrorBanner, PageHeader, RingTile, useServiceLoad } from "./common";

const fetchContacts = (svc: WalletService) => svc.listContacts();

type View = { mode: "list" } | { mode: "add" } | { mode: "edit"; contact: AddressBookEntry };

export function Contacts() {
  const { data, loading, error, retry } = useServiceLoad(fetchContacts);
  const [view, setView] = useState<View>({ mode: "list" });

  if (view.mode !== "list") {
    return (
      <ContactForm
        contact={view.mode === "edit" ? view.contact : undefined}
        onClose={() => setView({ mode: "list" })}
      />
    );
  }

  const contacts = [...(data ?? [])].sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="h-full flex flex-col">
      <PageHeader title="Contacts" onBack={() => goBack()} />
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {loading ? (
          <SkeletonList rows={4} />
        ) : error ? (
          <LoadErrorBanner
            title="Couldn't load contacts"
            error={error}
            onRetry={retry}
            className="mt-2 mx-2"
          />
        ) : contacts.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-2 px-6 pt-12">
            <RingTile />
            <h2 className="text-heading text-content m-0 mt-5">No contacts yet</h2>
            <p className="text-body-sm text-content-muted m-0 max-w-64">
              Save the people you pay so you never paste an address twice.
            </p>
            <Button onClick={() => setView({ mode: "add" })} className="rounded-full! mt-3">
              Add contact
            </Button>
          </div>
        ) : (
          contacts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setView({ mode: "edit", contact: c })}
              aria-label={`Edit ${c.label}`}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-md text-left transition-colors duration-(--motion-fast) ease-standard hover:bg-surface-hover active:bg-surface-pressed"
            >
              <Avatar address={c.address} size={32} />
              <span className="flex-1 min-w-0">
                <span className="text-body text-content block truncate">{c.label}</span>
                <span className="text-mono-caption text-content-muted block truncate mt-0.5">
                  {contactLine(c)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>

      {!loading && !error && contacts.length > 0 && (
        <div className="shrink-0 px-3 pb-3 pt-1">
          <Button
            variant="secondary"
            size="lg"
            full
            className="rounded-full! justify-start! px-6!"
            onClick={() => setView({ mode: "add" })}
          >
            Add contact
          </Button>
        </div>
      )}
    </div>
  );
}
