"use client";

import { Eye, EyeOff, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { computeMargin, computeTotals } from "@/lib/billing/compute";
import {
  editorToDraft,
  lineProblemLabel,
  parseEditorLine,
  type EditorDocument,
  type EditorLine,
} from "@/lib/billing/editor";
import {
  centsToInput,
  formatEuros,
  formatPercent,
  formatQuantity,
  lineCostCents,
  lineNetCents,
  parseQuantity,
  quantityToInput,
} from "@/lib/billing/money";
import type { CustomerOption } from "../clients/actions";
import type { ProductOption } from "../produits/actions";
import { deleteDraft, issueDocument, saveDraft } from "./actions";
import { CustomerPicker } from "./customer-picker";
import { ProductAdder } from "./product-adder";

const VAT_RATES = [2000, 1000, 550, 210, 0];
const AUTOSAVE_DELAY = 800;
const storageKey = (id: string) => `facturation:brouillon:${id}`;

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string };

let keySeed = 0;
const newKey = () => `n${Date.now().toString(36)}${(keySeed++).toString(36)}`;

const fieldClass =
  "h-12 w-full min-w-0 border border-line-strong bg-surface-raised px-3 text-body text-ink placeholder:text-ink-muted focus-visible:border-teal-deep aria-invalid:border-danger";

export function DocumentEditor({
  initial,
  persisted,
  updatedAt,
  customers: initialCustomers,
  products: initialProducts,
  franchise,
  defaultVatRateBp,
  paymentTermsDays,
  missingCompany,
  sourceLabel,
}: {
  initial: EditorDocument;
  /** Le brouillon existe déjà en base. */
  persisted: boolean;
  updatedAt: string | null;
  customers: CustomerOption[];
  products: ProductOption[];
  franchise: boolean;
  defaultVatRateBp: number;
  paymentTermsDays: number;
  missingCompany: string[];
  sourceLabel?: string;
}) {
  const router = useRouter();
  const [doc, setDoc] = useState<EditorDocument>(initial);
  const [customers, setCustomers] = useState(initialCustomers);
  const [products, setProducts] = useState(initialProducts);
  const [save, setSave] = useState<SaveState>(
    persisted && updatedAt ? { kind: "saved", at: updatedAt } : { kind: "idle" },
  );
  const [showMargin, setShowMargin] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issuing, startIssuing] = useTransition();
  const [deleting, startDeleting] = useTransition();

  const [saved, setSaved] = useState(persisted);
  const changed = useRef(false);
  const isPersisted = useRef(persisted);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(doc);
  const issuingRef = useRef(false);
  useEffect(() => {
    latest.current = doc;
  }, [doc]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const costOf = useCallback(
    (id: string) => productsById.get(id)?.purchase_price_cents ?? null,
    [productsById],
  );

  // Reprise : une saisie gardée sur l'appareil, plus récente que la base
  // (réseau coupé, onglet fermé avant l'enregistrement), est restaurée.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(initial.id));
      if (!raw) return;
      const backup = JSON.parse(raw) as { at: string; doc: EditorDocument };
      if (!updatedAt || backup.at > updatedAt) {
        changed.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restauration unique au montage
        setDoc(backup.doc);
      } else {
        window.localStorage.removeItem(storageKey(initial.id));
      }
    } catch {
      // Stockage indisponible (navigation privée) : rien à restaurer.
    }
  }, [initial.id, updatedAt]);

  const runSave = useCallback(async () => {
    if (issuingRef.current) return;
    const snapshot = latest.current;
    const { draft } = editorToDraft(snapshot, costOf);
    setSave({ kind: "saving" });
    try {
      const result = await saveDraft(draft);
      if (!result.ok) {
        setSave({ kind: "error", message: result.message });
        return;
      }
      setSave({ kind: "saved", at: result.savedAt ?? new Date().toISOString() });
      if (!isPersisted.current) {
        isPersisted.current = true;
        setSaved(true);
        // L'adresse devient celle du brouillon : un rechargement le reprend.
        window.history.replaceState(null, "", `/facturation/documents/${snapshot.id}/modifier`);
      }
      if (latest.current === snapshot) {
        try {
          window.localStorage.removeItem(storageKey(snapshot.id));
        } catch {}
      }
    } catch {
      setSave({ kind: "error", message: "Connexion perdue : la saisie est gardée sur cet appareil." });
    }
  }, [costOf]);

  // Enregistrement automatique après chaque modification.
  useEffect(() => {
    if (!changed.current) return;
    try {
      window.localStorage.setItem(
        storageKey(doc.id),
        JSON.stringify({ at: new Date().toISOString(), doc }),
      );
    } catch {}
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(runSave, AUTOSAVE_DELAY);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [doc, runSave]);

  // Écran quitté ou application mise en arrière-plan : enregistrement immédiat.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden" && timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void runSave();
      }
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, [runSave]);

  const update = (patch: Partial<EditorDocument>) => {
    changed.current = true;
    setIssueError(null);
    setDoc((d) => ({ ...d, ...patch }));
  };

  const updateLine = (key: string, patch: Partial<EditorLine>) => {
    changed.current = true;
    setIssueError(null);
    setDoc((d) => ({
      ...d,
      lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    }));
  };

  const removeLine = (key: string) => {
    changed.current = true;
    setDoc((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) }));
  };

  const addProduct = (product: ProductOption) => {
    changed.current = true;
    setDoc((d) => {
      const existing = d.lines.find((l) => l.product_id === product.id);
      if (existing) {
        const quantity = (parseQuantity(existing.quantity) ?? 0) + 1000;
        return {
          ...d,
          lines: d.lines.map((l) =>
            l.key === existing.key ? { ...l, quantity: quantityToInput(quantity) } : l,
          ),
        };
      }
      return {
        ...d,
        lines: [
          ...d.lines,
          {
            key: newKey(),
            product_id: product.id,
            designation: product.name,
            reference: product.reference,
            unit: product.unit,
            quantity: "1",
            unit_price: centsToInput(product.sale_price_cents),
            discount: "",
            vat_rate_bp: franchise ? 0 : product.vat_rate_bp,
            cost: "",
          },
        ],
      };
    });
  };

  const addFreeLine = () => {
    changed.current = true;
    setDoc((d) => ({
      ...d,
      lines: [
        ...d.lines,
        {
          key: newKey(),
          product_id: null,
          designation: "",
          reference: "",
          unit: "",
          quantity: "1",
          unit_price: "",
          discount: "",
          vat_rate_bp: franchise ? 0 : defaultVatRateBp,
          cost: "",
        },
      ],
    }));
  };

  const { draft, problems } = useMemo(() => editorToDraft(doc, costOf), [doc, costOf]);
  const totals = useMemo(() => computeTotals(draft.lines), [draft.lines]);
  const margin = useMemo(() => computeMargin(draft.lines), [draft.lines]);
  const customer = customers.find((c) => c.id === doc.customer_id) ?? null;
  const label = doc.kind === "invoice" ? "facture" : "devis";

  const issue = () => {
    setIssueError(null);
    if (!doc.customer_id) return setIssueError("Choisissez un client.");
    if (doc.lines.length === 0) return setIssueError("Ajoutez au moins une ligne.");
    if (problems.size > 0) return setIssueError("Complétez les lignes signalées en rouge.");
    if (missingCompany.length > 0) {
      return setIssueError(
        `Complétez d'abord les réglages de l'entreprise : ${missingCompany.join(", ")}.`,
      );
    }
    if (timer.current) clearTimeout(timer.current);
    issuingRef.current = true;
    startIssuing(async () => {
      try {
        const result = await issueDocument(draft);
        if (!result.ok) {
          issuingRef.current = false;
          setConfirming(false);
          setIssueError(result.message);
          return;
        }
        try {
          window.localStorage.removeItem(storageKey(doc.id));
        } catch {}
        router.replace(`/facturation/documents/${doc.id}?ok=emis`);
      } catch {
        // Réponse perdue : une nouvelle tentative est sans risque (émission idempotente).
        issuingRef.current = false;
        setConfirming(false);
        setIssueError("La connexion a été interrompue. Réessayez : la facture ne sera pas émise deux fois.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {sourceLabel && <p className="bg-teal-soft p-3 text-body">{sourceLabel}</p>}

      <fieldset className="flex gap-2">
        <legend className="sr-only">Type de document</legend>
        {(
          [
            ["invoice", "Facture"],
            ["quote", "Devis"],
          ] as const
        ).map(([value, text]) => (
          <label
            key={value}
            className={cn(
              "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill px-4 text-label ring-1 ring-line sm:flex-none",
              doc.kind === value && "bg-ink text-on-inverse ring-ink",
              doc.source_document_id && "cursor-not-allowed opacity-60",
            )}
          >
            <input
              type="radio"
              name="kind"
              value={value}
              checked={doc.kind === value}
              disabled={Boolean(doc.source_document_id)}
              onChange={() => update({ kind: value })}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </fieldset>

      <CustomerPicker
        customers={customers}
        value={doc.customer_id}
        onChange={(id) => update({ customer_id: id })}
        onCreated={(c) => setCustomers((list) => [...list, c].sort((a, b) => a.name.localeCompare(b.name, "fr")))}
      />

      <section aria-labelledby="lignes" className="flex flex-col gap-3">
        <h2 id="lignes" className="text-h3">
          Lignes
        </h2>
        {doc.lines.length === 0 && (
          <p className="text-body text-ink-muted">Ajoutez un produit du catalogue ou une ligne libre.</p>
        )}
        <ol className="flex flex-col gap-3">
          {doc.lines.map((line, index) => (
            <LineEditor
              key={line.key}
              index={index}
              line={line}
              product={line.product_id ? (productsById.get(line.product_id) ?? null) : null}
              problems={problems.get(line.key) ?? []}
              franchise={franchise}
              showMargin={showMargin}
              costOf={costOf}
              onChange={(patch) => updateLine(line.key, patch)}
              onRemove={() => removeLine(line.key)}
            />
          ))}
        </ol>
        <ProductAdder
          products={products}
          franchise={franchise}
          defaultVatRateBp={defaultVatRateBp}
          onAddProduct={addProduct}
          onAddFreeLine={addFreeLine}
          onCreated={(p) => setProducts((list) => [...list, p].sort((a, b) => a.name.localeCompare(b.name, "fr")))}
        />
      </section>

      <section aria-labelledby="dates" className="flex flex-col gap-4">
        <h2 id="dates" className="text-h3">
          Dates et mentions
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateField
            label={doc.kind === "invoice" ? "Date de la facture" : "Date du devis"}
            value={doc.issue_date}
            onChange={(v) => update({ issue_date: v })}
          />
          <DateField
            label={doc.kind === "invoice" ? "Échéance (facultatif)" : "Valable jusqu'au (facultatif)"}
            hint={
              doc.kind === "invoice"
                ? `Vide : ${paymentTermsDays} jour${paymentTermsDays > 1 ? "s" : ""} après la date de la facture.`
                : "Vide : durée de validité des réglages."
            }
            value={doc.due_date}
            onChange={(v) => update({ due_date: v })}
          />
        </div>
        <details className="border border-line p-4">
          <summary className="min-h-8 cursor-pointer text-label">Plus d&apos;options</summary>
          <div className="mt-4 flex flex-col gap-4">
            <DateField
              label="Date de livraison, si différente"
              value={doc.sale_date}
              onChange={(v) => update({ sale_date: v })}
            />
            <TextArea
              label="Conditions de paiement (facultatif)"
              hint="Vide : conditions des réglages."
              value={doc.payment_terms_text}
              onChange={(v) => update({ payment_terms_text: v })}
            />
            <TextArea
              label="Note imprimée sur le document (facultatif)"
              value={doc.notes}
              onChange={(v) => update({ notes: v })}
            />
          </div>
        </details>
      </section>

      <section aria-labelledby="totaux" className="flex flex-col gap-3 border-t-2 border-ink pt-4">
        <h2 id="totaux" className="sr-only">
          Totaux
        </h2>
        <dl className="flex flex-col gap-1 text-body">
          <Row label="Total HT" value={formatEuros(totals.totalHt)} />
          {!franchise &&
            totals.vatBreakdown.map((row) => (
              <Row
                key={row.rate_bp}
                label={`TVA ${formatPercent(row.rate_bp)}`}
                value={formatEuros(row.vat_cents)}
              />
            ))}
          {franchise && <p className="text-caption text-ink-muted">TVA non applicable, art. 293 B du CGI.</p>}
          <Row label="Total TTC" value={formatEuros(totals.totalTtc)} strong />
        </dl>

        <Button
          variant="secondary"
          onClick={() => setShowMargin((v) => !v)}
          aria-expanded={showMargin}
          className="self-start"
        >
          {showMargin ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          {showMargin ? "Masquer ma marge" : "Voir ma marge"}
        </Button>
        {showMargin && (
          <div className="flex flex-col gap-1 bg-wheat-soft p-4 text-wheat-ink">
            <p className="text-caption font-semibold">Privé : n&apos;apparaît jamais sur le document du client.</p>
            <Row label="Coût d'achat HT" value={formatEuros(margin.cost)} />
            <Row
              label="Marge brute"
              value={`${formatEuros(margin.margin)}${margin.rateBp !== null ? ` (${formatPercent(margin.rateBp)})` : ""}`}
              strong
            />
            {!margin.complete && (
              <p className="text-caption font-semibold text-danger">
                Marge incomplète : coût d&apos;achat inconnu pour au moins une ligne.
              </p>
            )}
            <p className="text-caption">Coûts du catalogue à cet instant ; ils seront figés à l&apos;émission.</p>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-3">
        <p aria-live="polite" className="text-caption text-ink-muted">
          <SaveStatus state={save} onRetry={() => void runSave()} />
        </p>
        {issueError && (
          <p role="alert" className="border-2 border-danger bg-surface-raised p-4 text-body font-semibold text-danger">
            {issueError}
          </p>
        )}
        {confirming ? (
          <div className="flex flex-col gap-3 border-2 border-ink p-4">
            <p className="text-body">
              Émettre {doc.kind === "invoice" ? "la facture" : "le devis"} de{" "}
              <strong>{formatEuros(totals.totalTtc)}</strong>
              {customer && <> pour {customer.name}</>} ? Elle recevra un numéro définitif et ne pourra plus être
              modifiée.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button size="lg" onClick={issue} disabled={issuing}>
                {issuing ? "Émission…" : `Émettre ${doc.kind === "invoice" ? "la facture" : "le devis"}`}
              </Button>
              <Button variant="secondary" size="lg" onClick={() => setConfirming(false)} disabled={issuing}>
                Revenir à la saisie
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button size="lg" onClick={() => setConfirming(true)}>
              Émettre {doc.kind === "invoice" ? "la facture" : "le devis"}
            </Button>
            {saved && (
              <ButtonLink
                href={`/facturation/documents/${doc.id}/pdf`}
                target="_blank"
                variant="secondary"
                size="lg"
              >
                Aperçu du PDF
              </ButtonLink>
            )}
          </div>
        )}
        {saved && (
          <Button
            variant="secondary"
            className="self-start text-danger"
            disabled={deleting}
            onClick={() => {
              if (!window.confirm(`Supprimer ce brouillon de ${label} ?`)) return;
              if (timer.current) clearTimeout(timer.current);
              issuingRef.current = true;
              try {
                window.localStorage.removeItem(storageKey(doc.id));
              } catch {}
              startDeleting(async () => {
                const result = await deleteDraft(doc.id);
                if (result && !result.ok) {
                  issuingRef.current = false;
                  setIssueError(result.message);
                }
              });
            }}
          >
            <Trash2 aria-hidden />
            {deleting ? "Suppression…" : "Supprimer le brouillon"}
          </Button>
        )}
      </div>
    </div>
  );
}

function LineEditor({
  index,
  line,
  product,
  problems,
  franchise,
  showMargin,
  costOf,
  onChange,
  onRemove,
}: {
  index: number;
  line: EditorLine;
  product: ProductOption | null;
  problems: string[];
  franchise: boolean;
  showMargin: boolean;
  costOf: (id: string) => number | null;
  onChange: (patch: Partial<EditorLine>) => void;
  onRemove: () => void;
}) {
  const [showDiscount, setShowDiscount] = useState(line.discount !== "");
  const parsed = parseEditorLine(line, costOf).line;
  const id = `ligne-${line.key}`;
  const rates = VAT_RATES.includes(line.vat_rate_bp) ? VAT_RATES : [...VAT_RATES, line.vat_rate_bp];
  const quantity = parseQuantity(line.quantity);
  const lowStock =
    product?.stock_milli !== null &&
    product?.stock_milli !== undefined &&
    typeof quantity === "number" &&
    quantity > product.stock_milli;
  const has = (p: string) => problems.includes(p);

  return (
    <li className={cn("flex flex-col gap-3 border p-3 sm:p-4", problems.length ? "border-danger" : "border-line")}>
      <div className="flex items-start gap-2">
        <label htmlFor={`${id}-designation`} className="sr-only">
          Désignation de la ligne {index + 1}
        </label>
        <input
          id={`${id}-designation`}
          value={line.designation}
          onChange={(e) => onChange({ designation: e.target.value })}
          placeholder="Désignation"
          aria-invalid={has("designation") || undefined}
          className={cn(fieldClass, "font-semibold")}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Retirer la ligne ${index + 1}`}
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-pill text-ink-muted hover:bg-teal-soft hover:text-danger"
        >
          <Trash2 aria-hidden className="size-5" />
        </button>
      </div>
      <div className={cn("grid gap-2", franchise ? "grid-cols-2" : "grid-cols-[1fr_1.4fr_1fr]")}>
        <SmallField label="Quantité" id={`${id}-qte`}>
          <input
            id={`${id}-qte`}
            value={line.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={has("quantity") || undefined}
            className={fieldClass}
          />
        </SmallField>
        <SmallField label="Prix HT (€)" id={`${id}-prix`}>
          <input
            id={`${id}-prix`}
            value={line.unit_price}
            onChange={(e) => onChange({ unit_price: e.target.value })}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            aria-invalid={has("unit_price") || undefined}
            className={fieldClass}
          />
        </SmallField>
        {!franchise && (
          <SmallField label="TVA" id={`${id}-tva`}>
            <select
              id={`${id}-tva`}
              value={line.vat_rate_bp}
              onChange={(e) => onChange({ vat_rate_bp: Number(e.target.value) })}
              className={cn(fieldClass, "px-2")}
            >
              {rates.map((rate) => (
                <option key={rate} value={rate}>
                  {formatPercent(rate)}
                </option>
              ))}
            </select>
          </SmallField>
        )}
      </div>
      {showDiscount ? (
        <div className="grid grid-cols-2 gap-2">
          <SmallField label="Remise (%)" id={`${id}-remise`}>
            <input
              id={`${id}-remise`}
              value={line.discount}
              onChange={(e) => onChange({ discount: e.target.value })}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={has("discount") || undefined}
              className={fieldClass}
            />
          </SmallField>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowDiscount(true)}
          className="min-h-11 self-start text-label underline underline-offset-4"
        >
          Ajouter une remise
        </button>
      )}
      {!line.product_id && showMargin && (
        <div className="grid grid-cols-2 gap-2">
          <SmallField label="Coût d'achat HT (€), privé" id={`${id}-cout`}>
            <input
              id={`${id}-cout`}
              value={line.cost}
              onChange={(e) => onChange({ cost: e.target.value })}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Inconnu"
              aria-invalid={has("cost") || undefined}
              className={fieldClass}
            />
          </SmallField>
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-caption">
        <span className="text-ink-muted">
          {line.reference && `Réf. ${line.reference} · `}
          {product?.stock_milli !== null && product?.stock_milli !== undefined && (
            <span className={cn(lowStock && "font-semibold text-danger")}>
              Stock : {formatQuantity(product.stock_milli)}
            </span>
          )}
        </span>
        <span className="text-body font-semibold tabular-nums">
          {parsed ? formatEuros(lineNetCents(parsed.quantity_milli, parsed.unit_price_cents, parsed.discount_bp)) : "-"} HT
        </span>
      </div>
      {showMargin && parsed && (
        <p className="text-caption text-wheat-ink">
          {parsed.unit_cost_cents === null
            ? "Coût d'achat inconnu : marge incomplète."
            : `Marge : ${formatEuros(
                lineNetCents(parsed.quantity_milli, parsed.unit_price_cents, parsed.discount_bp) -
                  (lineCostCents(parsed.quantity_milli, parsed.unit_cost_cents) ?? 0),
              )}`}
        </p>
      )}
      {problems.length > 0 && (
        <p className="text-caption font-semibold text-danger">
          À corriger : {problems.map((p) => lineProblemLabel[p as keyof typeof lineProblemLabel]).join(", ")}.
        </p>
      )}
    </li>
  );
}

function SmallField({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-caption font-semibold text-ink-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function DateField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `date-${label.replace(/\W+/g, "-")}`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass} />
      {hint && <p className="text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

function TextArea({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `texte-${label.replace(/\W+/g, "-")}`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        className="w-full border border-line-strong bg-surface-raised px-3 py-2 text-body focus-visible:border-teal-deep"
      />
      {hint && <p className="text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", strong && "text-body-lg font-bold")}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.kind === "saving") return <>Enregistrement…</>;
  if (state.kind === "saved") {
    const time = new Date(state.at).toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris",
    });
    return <>Brouillon enregistré à {time}. Vous pouvez quitter l&apos;écran et le reprendre plus tard.</>;
  }
  if (state.kind === "error") {
    return (
      <span className="font-semibold text-danger">
        Non enregistré : {state.message}{" "}
        <button type="button" onClick={onRetry} className="underline underline-offset-4">
          Réessayer
        </button>
      </span>
    );
  }
  return <>Le brouillon s&apos;enregistre automatiquement dès la première saisie.</>;
}
