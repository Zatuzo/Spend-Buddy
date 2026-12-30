import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";
import type { HealthStatus } from "@/lib/finance";
import { formatIDRNumber } from "@/lib/format";

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}

export function StatusBadge({ status, children }: { status: HealthStatus; children?: ReactNode }) {
  const Icon = status === "green" ? CheckCircle2 : status === "yellow" ? AlertTriangle : ShieldAlert;
  const label = status === "green" ? "Steady" : status === "yellow" ? "Take it easy" : "Needs attention";
  return (
    <span className={`status-badge status-${status}`}>
      <Icon size={12} aria-hidden="true" />
      {children ?? label}
    </span>
  );
}

export function IDR({ value, className = "" }: { value: number; className?: string }) {
  const rounded = Math.round(value);
  return (
    <span className={`idr-amount ${className}`}>
      {rounded < 0 ? "−" : ""}
      <span className="idr-prefix">Rp</span>
      {formatIDRNumber(rounded)}
    </span>
  );
}

export function MoneyTextInput({
  id,
  name,
  value,
  onValueChange,
  placeholder = "250.000",
  required = false,
  autoFocus = false,
}: {
  id?: string;
  name?: string;
  value: string;
  onValueChange: (rawDigits: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
}) {
  const numeric = Number(value);
  const formatted = value && Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric).toLocaleString("id-ID") : "";

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      value={formatted}
      placeholder={placeholder}
      required={required}
      autoFocus={autoFocus}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "");
        onValueChange(digits);
      }}
    />
  );
}

export function ProgressBar({ value, status = "green" }: { value: number; status?: HealthStatus }) {
  return <div className="progress-track"><div className={`progress-fill fill-${status}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="empty-state"><div className="empty-icon">✳</div><strong>{title}</strong><p>{body}</p></div>;
}

export function RouteSwitch({
  ariaLabel,
  items,
  activeHref,
}: {
  ariaLabel: string;
  items: { href: string; label: string }[];
  activeHref: string;
}) {
  return (
    <nav className="route-switch" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = activeHref === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`route-switch-link ${active ? "active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
