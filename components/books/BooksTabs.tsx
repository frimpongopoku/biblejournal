import Link from "next/link";

/** Library | Notebook switch at the top of Books. */
export function BooksTabs({ active }: { active: "library" | "notebook" }) {
  const tab = (id: "library" | "notebook", href: string, label: string) => (
    <Link href={href} aria-current={active === id ? "page" : undefined}
      className="h-8 px-3.5 rounded-[9px] font-sans text-[13px] flex items-center"
      style={{ background: active === id ? "var(--bj-bg-soft)" : "transparent", color: active === id ? "var(--bj-ink)" : "var(--bj-ink3)", boxShadow: active === id ? "inset 0 1px 0 var(--m-hi), 0 1px 2px rgba(0,0,0,.2)" : "none" }}>
      {label}
    </Link>
  );
  return (
    <nav aria-label="Books" className="bj-well flex gap-0.5 p-[3px] rounded-xl">
      {tab("library", "/books", "Library")}
      {tab("notebook", "/books/notebook", "Notebook")}
    </nav>
  );
}
