"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowDownLeft, ArrowUpRight, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { formatCount, formatIDR, formatShortDate } from "@/lib/format";
import { Button, Card, EmptyState, PageHeading } from "@/components/ui";
import QuickAdd from "@/components/quick-add";

export default function History() {
  const transactions = useLiveQuery(() => db.transactions.orderBy("date").reverse().toArray(), []);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const categories = useMemo(() => [...new Set((transactions ?? []).map((item) => item.category))].sort(), [transactions]);
  const filtered = useMemo(() => (transactions ?? []).filter((transaction) => {
    const matchesSearch = `${transaction.title} ${transaction.category} ${transaction.note ?? ""}`.toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (typeFilter === "all" || transaction.type === typeFilter) && (categoryFilter === "all" || transaction.category === categoryFilter);
  }), [transactions, search, typeFilter, categoryFilter]);
  const totalExpenses = filtered.filter((item) => item.type === "expense").reduce((sum, item) => sum + item.amount, 0);
  const totalIncome = filtered.filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0);

  async function removeTransaction(id: number | undefined) {
    if (id === undefined) return;
    setError("");
    try {
      await db.transactions.delete(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete transaction.");
    }
  }

  return (
    <>
      <PageHeading eyebrow="THE LITTLE THINGS ADD UP" title="Money, in motion." description="A clear look at what’s coming in and going out." action={<Button onClick={() => setAdding(true)}><span>+</span> Add transaction</Button>} />
      <div className="history-summary">
        <Card className="history-total"><span>INCOME IN VIEW</span><strong className="text-green">+{formatIDR(totalIncome)}</strong><small>{formatCount(filtered.filter((item) => item.type === "income").length, "entry", "entries")}</small></Card>
        <Card className="history-total"><span>SPENT IN VIEW</span><strong className="text-rose">−{formatIDR(totalExpenses)}</strong><small>{formatCount(filtered.filter((item) => item.type === "expense").length, "entry", "entries")}</small></Card>
        <Card className="history-total"><span>NET MOVEMENT</span><strong>{totalIncome - totalExpenses < 0 ? "−" : "+"}{formatIDR(Math.abs(totalIncome - totalExpenses))}</strong><small>For the selected activity</small></Card>
      </div>
      <Card className="history-list-card">
        <div className="history-tools">
          <div className="history-list-title"><div><div className="eyebrow">YOUR ACTIVITY</div><h2>Transaction history</h2></div><span className="count-pill">{filtered.length}</span></div>
          <div className="filter-row">
            <label className="search-box"><Search size={16} /><input aria-label="Search transactions" placeholder="Search transactions…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <label className="filter-select"><SlidersHorizontal size={15} /><select aria-label="Filter by type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All activity</option><option value="expense">Expenses</option><option value="income">Income</option></select></label>
            <label className="filter-select category-select"><select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="all">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
          </div>
        </div>
        {error && <p className="form-error inline-error" role="alert">{error}</p>}
        {transactions === undefined ? <div className="loading-card">Loading transactions…</div> : filtered.length === 0 ? <EmptyState title="No activity found" body={search || typeFilter !== "all" || categoryFilter !== "all" ? "Try another search or filter." : "Add a transaction to start your history."} /> : (
          <div className="transaction-list">
            {filtered.map((transaction) => {
              const incoming = transaction.type === "income";
              return <div className="transaction-row" key={transaction.id}>
                <div className={`transaction-icon ${incoming ? "transaction-income" : "transaction-expense"}`}>{incoming ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</div>
                <div className="transaction-info"><strong>{transaction.title}</strong><span>{transaction.category}{transaction.note && <> · {transaction.note}</>}</span></div>
                <div className="transaction-date">{formatShortDate(transaction.date)}</div>
                <strong className={`transaction-amount ${incoming ? "text-green" : ""}`}>{incoming ? "+" : "−"}{formatIDR(transaction.amount)}</strong>
                <button className="delete-transaction" onClick={() => void removeTransaction(transaction.id)} aria-label={`Delete ${transaction.title}`}><Trash2 size={15} /></button>
              </div>;
            })}
          </div>
        )}
        <div className="local-data-foot"><span className="live-dot" /> Stored only in your browser’s IndexedDB</div>
      </Card>
      <QuickAdd type={adding ? "transaction" : null} onClose={() => setAdding(false)} />
    </>
  );
}
