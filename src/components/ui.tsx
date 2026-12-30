import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { HealthStatus } from "@/lib/finance";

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
  return <span className={`status-badge status-${status}`}><span className="status-dot" />{children ?? (status === "green" ? "On track" : status === "yellow" ? "Take it easy" : "Tight budget")}</span>;
}

export function ProgressBar({ value, status = "green" }: { value: number; status?: HealthStatus }) {
  return <div className="progress-track"><div className={`progress-fill fill-${status}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="empty-state"><div className="empty-icon">✳</div><strong>{title}</strong><p>{body}</p></div>;
}
