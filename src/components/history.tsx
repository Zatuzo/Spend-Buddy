"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, CircleAlert, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { db, type Transaction } from "@/lib/db";
import { formatIDR, formatShortDate } from "@/lib/format";
import { Button, Card, RouteSwitch } from "@/components/ui";
import QuickAdd from "@/components/quick-add";

type TransactionTypeFilter = "all" | "expense" | "income";

function formatGroupDate(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function History() {
  const transactions = useLiveQuery(() => db.transactions.orderBy("date").reverse().toArray(), []);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TransactionTypeFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const filterDialog = useRef<HTMLDialogElement>(null);
  const detailsDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = filterDialog.current;
    if (!dialog) return;
    if (filterOpen && !dialog.open) dialog.showModal();
    if (!filterOpen && dialog.open) dialog.close();
  }, [filterOpen]);

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (detailsOpen && !dialog.open) dialog.showModal();
    if (!detailsOpen && dialog.open) dialog.close();
  }, [detailsOpen]);

  const categories = useMemo(
    () => [...new Set((transactions ?? []).map((item) => item.category))].sort(),
    [transactions],
  );
  const filtered = useMemo(() => (transactions ?? []).filter((transaction) => {
    const matchesSearch = `${transaction.title} ${transaction.category} ${transaction.note ?? ""}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    return matchesSearch &&
      (typeFilter === "all" || transaction.type === typeFilter) &&
      (categoryFilter === "all" || transaction.category === categoryFilter);
  }), [transactions, search, typeFilter, categoryFilter]);
  const groups = useMemo(() => {
    const byDate = new Map<string, Transaction[]>();
    for (const transaction of filtered) {
      const group = byDate.get(transaction.date) ?? [];
      group.push(transaction);
      byDate.set(transaction.date, group);
    }
    return [...byDate.entries()].map(([date, items]) => ({ date, items }));
  }, [filtered]);
  const totalExpenses = filtered
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + item.amount, 0);
  const totalIncome = filtered
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + item.amount, 0);
  const netMovement = totalIncome - totalExpenses;
  const hasActiveFilters = Boolean(search.trim()) || typeFilter !== "all" || categoryFilter !== "all";
  const activeFilterCount = Number(typeFilter !== "all") + Number(categoryFilter !== "all");

  function clearFilters() {
    setSearch("");
    setTypeFilter("all");
    setCategoryFilter("all");
  }

  function openDetails(transaction: Transaction) {
    setError("");
    setConfirmDelete(false);
    setSelectedTransaction(transaction);
    setDetailsOpen(true);
  }

  async function removeTransaction() {
    if (selectedTransaction?.id === undefined) return;
    setDeleting(true);
    setError("");
    try {
      await db.transactions.delete(selectedTransaction.id);
      setNotice("Transaction deleted.");
      setDetailsOpen(false);
      setSelectedTransaction(null);
      setConfirmDelete(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete this transaction.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <RouteSwitch
        ariaLabel="Activity section"
        activeHref="/history"
        items={[
          { href: "/history", label: "History" },
          { href: "/reflect", label: "Reflect" },
        ]}
      />
      <header className="activity-page-heading"><h1>Activity</h1></header>
      {notice && <div className="notice-success flex items-center gap-2" role="status"><CheckCircle2 size={16} />{notice}</div>}

      <Card className="history-summary-card">
        <div className="history-total">
          <span>INCOME</span>
          <strong className="text-green">+{formatIDR(totalIncome)}</strong>
        </div>
        <div className="history-total">
          <span>SPENDING</span>
          <strong className="text-rose">−{formatIDR(totalExpenses)}</strong>
        </div>
        <div className="history-total">
          <span>NET</span>
          <strong className={netMovement < 0 ? "text-rose" : "text-green"}>
            {netMovement < 0 ? "−" : "+"}{formatIDR(Math.abs(netMovement))}
          </strong>
        </div>
      </Card>

      <Card className="history-list-card">
        <div className="history-tools">
          <div className="history-list-title">
            <h2>Transactions</h2>
            <span className="count-pill">{filtered.length}</span>
          </div>
          <div className="activity-search-row">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <input
                aria-label="Search transactions"
                placeholder="Search transactions"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              className="activity-filter-button"
              onClick={() => setFilterOpen(true)}
              aria-haspopup="dialog"
            >
              <SlidersHorizontal size={16} />
              Filter{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
            </Button>
          </div>
          {hasActiveFilters && (
            <div className="active-filters" aria-live="polite">
              {search.trim() && <span className="active-filter-chip">Search: {search.trim()}</span>}
              {typeFilter !== "all" && (
                <span className="active-filter-chip">{typeFilter === "income" ? "Income" : "Expenses"}</span>
              )}
              {categoryFilter !== "all" && <span className="active-filter-chip">{categoryFilter}</span>}
              <button type="button" className="quiet-link" onClick={clearFilters}>Clear filters</button>
            </div>
          )}
        </div>

        {error && !detailsOpen && <p className="form-error inline-error flex items-start gap-2" role="alert"><CircleAlert size={16} className="mt-0.5 shrink-0" />{error}</p>}
        {transactions === undefined ? (
          <div className="activity-skeleton" role="status" aria-label="Loading transaction history">
            <span className="skeleton-bar skeleton-heading" />
            <span className="skeleton-bar" />
            <span className="skeleton-bar" />
            <span className="skeleton-bar" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="activity-empty">
            <p>{hasActiveFilters ? "No transactions match these filters." : "Your transactions will show up here."}</p>
            {hasActiveFilters ? (
              <Button type="button" variant="secondary" onClick={clearFilters}>Clear filters</Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setAdding(true)}>Add transaction</Button>
            )}
          </div>
        ) : (
          <div className="transaction-groups">
            {groups.map(({ date, items }) => (
              <section className="transaction-group" key={date} aria-label={formatGroupDate(date)}>
                <h3>{formatGroupDate(date)}</h3>
                <div className="transaction-list">
                  {items.map((transaction) => {
                    const incoming = transaction.type === "income";
                    return (
                      <button
                        type="button"
                        className="transaction-row"
                        key={transaction.id}
                        onClick={() => openDetails(transaction)}
                        aria-label={`View ${transaction.title}, ${incoming ? "income" : "expense"}, ${formatIDR(transaction.amount)}, ${formatGroupDate(transaction.date)}`}
                      >
                        <span className={`transaction-icon ${incoming ? "transaction-income" : "transaction-expense"}`}>
                          {incoming ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                        </span>
                        <span className="transaction-info">
                          <strong>{transaction.title}</strong>
                          <span>{transaction.category}{transaction.note && <> · {transaction.note}</>}</span>
                        </span>
                        <span className="transaction-date">{formatShortDate(transaction.date)}</span>
                        <strong className={`transaction-amount ${incoming ? "text-green" : ""}`}>
                          {incoming ? "+" : "−"}{formatIDR(transaction.amount)}
                        </strong>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
        <div className="local-data-foot">Stored only in your browser’s IndexedDB</div>
      </Card>

      <dialog
        ref={filterDialog}
        className="activity-sheet"
        aria-labelledby="activity-filter-title"
        onClose={() => setFilterOpen(false)}
        onCancel={(event) => {
          event.preventDefault();
          setFilterOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setFilterOpen(false);
        }}
      >
        <div className="activity-sheet-content">
          <div className="activity-sheet-heading">
            <div><span className="eyebrow">ACTIVITY</span><h2 id="activity-filter-title">Filter transactions</h2></div>
            <button type="button" className="icon-button activity-sheet-close" onClick={() => setFilterOpen(false)} aria-label="Close filters">
              <X size={19} />
            </button>
          </div>
          <label className="activity-filter-field">Type
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as TransactionTypeFilter)}>
              <option value="all">All activity</option>
              <option value="expense">Expenses</option>
              <option value="income">Income</option>
            </select>
          </label>
          <label className="activity-filter-field">Category
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="all">All categories</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <div className="activity-sheet-actions">
            <Button type="button" variant="ghost" onClick={clearFilters}>Clear filters</Button>
            <Button type="button" variant="secondary" onClick={() => setFilterOpen(false)}>Done</Button>
          </div>
        </div>
      </dialog>

      <dialog
        ref={detailsDialog}
        className="activity-sheet"
        aria-labelledby="transaction-details-title"
        onClose={() => {
          setDetailsOpen(false);
          setSelectedTransaction(null);
          setConfirmDelete(false);
        }}
        onCancel={(event) => {
          event.preventDefault();
          setDetailsOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setDetailsOpen(false);
        }}
      >
        {selectedTransaction && (
          <div className="activity-sheet-content">
            <div className="activity-sheet-heading">
              <div><span className="eyebrow">TRANSACTION DETAILS</span><h2 id="transaction-details-title">{selectedTransaction.title}</h2></div>
              <button type="button" className="icon-button activity-sheet-close" onClick={() => setDetailsOpen(false)} aria-label="Close transaction details">
                <X size={19} />
              </button>
            </div>
            <dl className="transaction-details">
              <div><dt>Amount</dt><dd>{selectedTransaction.type === "income" ? "+" : "−"}{formatIDR(selectedTransaction.amount)}</dd></div>
              <div><dt>Type</dt><dd>{selectedTransaction.type === "income" ? "Income" : "Expense"}</dd></div>
              <div><dt>Category</dt><dd>{selectedTransaction.category}</dd></div>
              <div><dt>Date</dt><dd>{formatGroupDate(selectedTransaction.date)}</dd></div>
              {selectedTransaction.note && <div><dt>Note</dt><dd>{selectedTransaction.note}</dd></div>}
            </dl>
            {error && <p className="form-error flex items-start gap-2" role="alert"><CircleAlert size={16} className="mt-0.5 shrink-0" />{error}</p>}
            {confirmDelete ? (
              <div className="delete-confirmation">
                <p className="flex items-center gap-2" role="alert"><CircleAlert size={16} />Delete this transaction? This can’t be undone.</p>
                <div className="activity-sheet-actions">
                  <Button type="button" variant="ghost" disabled={deleting} onClick={() => setConfirmDelete(false)}>Keep transaction</Button>
                  <Button type="button" variant="danger" disabled={deleting} onClick={() => void removeTransaction()}>
                    {deleting ? "Deleting…" : error ? "Retry delete" : "Delete"}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="danger" className="transaction-delete-button" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={16} /> Delete transaction
              </Button>
            )}
          </div>
        )}
      </dialog>
      <QuickAdd type={adding ? "transaction" : null} onClose={() => setAdding(false)} />
    </>
  );
}
