"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { matchesTerms, normalizeSearch, searchTerms } from "@/lib/billing/search";
import { cn } from "@/lib/cn";
import { quickCreateCustomer, type CustomerOption } from "../clients/actions";

/** Choix du client : recherche rapide, ou création sans quitter la facture. */
export function CustomerPicker({
  customers,
  value,
  onChange,
  onCreated,
}: {
  customers: CustomerOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  onCreated: (customer: CustomerOption) => void;
}) {
  const selected = customers.find((c) => c.id === value) ?? null;
  const [open, setOpen] = useState(!selected);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Texte de recherche préparé une fois (plus de 800 clients importés) ;
  // téléphone aussi sans espaces (« 0761 » trouve « 07 61 96 07 86 »).
  const index = useMemo(
    () =>
      customers.map((customer) => ({
        customer,
        text: normalizeSearch(
          [customer.name, customer.city, customer.email, customer.phone, customer.phone.replace(/\s/g, "")].join(" "),
        ),
      })),
    [customers],
  );
  const matches = useMemo(() => {
    const terms = searchTerms(query);
    if (terms.length === 0) return customers.slice(0, 8);
    const found: CustomerOption[] = [];
    for (const entry of index) {
      if (!matchesTerms(entry.text, terms)) continue;
      found.push(entry.customer);
      if (found.length === 8) break;
    }
    return found;
  }, [customers, index, query]);

  if (selected && !open) {
    return (
      <div className="flex items-center justify-between gap-3 border border-line bg-surface-raised p-4">
        <div className="min-w-0">
          <p className="truncate text-body font-semibold">{selected.name}</p>
          <p className="truncate text-caption text-ink-muted">
            {selected.kind === "individual" ? "Particulier" : "Professionnel"}
            {selected.city && ` · ${selected.city}`}
          </p>
        </div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Changer
        </Button>
      </div>
    );
  }

  if (creating) {
    return (
      <NewCustomerForm
        initialName={query}
        onCancel={() => setCreating(false)}
        onCreated={(customer) => {
          onCreated(customer);
          onChange(customer.id);
          setCreating(false);
          setOpen(false);
          setQuery("");
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3 border border-line p-4">
      <label htmlFor="client-recherche" className="text-label">
        Client
      </label>
      <input
        id="client-recherche"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Nom, ville, téléphone…"
        autoComplete="off"
        enterKeyHint="search"
        className="h-12 w-full border border-line-strong bg-surface-raised px-4 text-body placeholder:text-ink-muted focus-visible:border-teal-deep"
      />
      {matches.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {matches.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  onChange(c.id);
                  setOpen(false);
                  setQuery("");
                }}
                className={cn(
                  "flex min-h-12 w-full flex-col items-start justify-center px-2 py-2 text-left hover:bg-teal-soft",
                  c.id === value && "bg-teal-soft",
                )}
              >
                <span className="text-body font-semibold">{c.name}</span>
                {(c.city || c.phone) && (
                  <span className="text-caption text-ink-muted">
                    {[c.city, c.phone].filter(Boolean).join(" · ")}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-ink-muted">Aucun client trouvé.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => setCreating(true)}>
          Nouveau client
        </Button>
        {selected && (
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Garder {selected.name}
          </Button>
        )}
      </div>
    </div>
  );
}

function NewCustomerForm({
  initialName,
  onCancel,
  onCreated,
}: {
  initialName: string;
  onCancel: () => void;
  onCreated: (customer: CustomerOption) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<"company" | "individual">("company");
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});

  return (
    <form
      className="flex flex-col gap-4 border-2 border-ink p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = Object.fromEntries(
          [...new FormData(event.currentTarget).entries()].map(([k, v]) => [k, String(v)]),
        );
        startTransition(async () => {
          const result = await quickCreateCustomer({ ...data, kind });
          if (result.ok) onCreated(result.customer);
          else {
            setMessage(result.message);
            setErrors(result.errors ?? {});
          }
        });
      }}
    >
      <p className="text-h3">Nouveau client</p>
      <fieldset className="flex gap-2">
        <legend className="sr-only">Type de client</legend>
        {(
          [
            ["company", "Professionnel"],
            ["individual", "Particulier"],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className={cn(
              "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill px-4 text-label ring-1 ring-line",
              kind === value && "bg-ink text-on-inverse ring-ink",
            )}
          >
            <input
              type="radio"
              name="kind-choice"
              value={value}
              checked={kind === value}
              onChange={() => setKind(value)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <Input
        label={kind === "company" ? "Raison sociale ou enseigne" : "Nom et prénom"}
        name="name"
        defaultValue={initialName}
        required
        autoComplete="off"
        error={errors.name}
      />
      {kind === "company" && (
        <Input label="Contact" name="contact_name" autoComplete="off" error={errors.contact_name} />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Téléphone" name="phone" type="tel" inputMode="tel" autoComplete="off" error={errors.phone} />
        <Input label="E-mail" name="email" type="email" inputMode="email" autoComplete="off" error={errors.email} />
      </div>
      <Input label="Adresse de facturation" name="address_line" autoComplete="off" error={errors.address_line} />
      <div className="grid grid-cols-[7rem_1fr] gap-4">
        <Input label="Code postal" name="postal_code" inputMode="numeric" autoComplete="off" error={errors.postal_code} />
        <Input label="Ville" name="city" autoComplete="off" error={errors.city} />
      </div>
      {kind === "company" && (
        <Input
          label="SIREN (facultatif)"
          name="siren"
          inputMode="numeric"
          hint="Exigé sur les factures entre professionnels avec la facturation électronique."
          autoComplete="off"
          error={errors.siren}
        />
      )}
      {message && (
        <p role="alert" className="text-body font-semibold text-danger">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Création…" : "Créer et choisir"}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
