import { useSyncExternalStore, type ButtonHTMLAttributes } from "react";
import { activeQueryCount, cancelQueries, subscribeQueries } from "../lib/query-cancellation";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean };
export function ConsultaButton({ loading, disabled, onClick, className, children, ...props }: Props) {
  const active = useSyncExternalStore(subscribeQueries, activeQueryCount, () => 0);
  return <button {...props} className={`${className ?? "btn"}${loading && active ? " consulta-button-cancel" : ""}`}
    disabled={loading ? !active : disabled} onClick={(event) => {
      if (loading) { event.preventDefault(); cancelQueries(); }
      else onClick?.(event);
    }}>{loading && active ? "❌ Cancelar consulta" : children}</button>;
}
