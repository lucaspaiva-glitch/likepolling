import Link from "next/link";

const pages = [
  { label: "Dashboard", href: "/" },
  { label: "Agenda", href: "/agenda" },
  { label: "Accounts", href: "/accounts" },
] as const;

export default function VaultNav({ current }: { current: (typeof pages)[number]["href"] }) {
  return (
    <nav aria-label="Vault" className="flex gap-2 text-sm">
      {pages.map(({ label, href }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={href === current ? "page" : undefined}
          className={href === current
            ? "rounded-md bg-sky-100 px-3 py-2 font-medium text-sky-900"
            : "rounded-md px-3 py-2 font-medium text-sky-800 hover:bg-sky-50"}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
