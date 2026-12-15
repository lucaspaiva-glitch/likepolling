import Link from "next/link";

const pages = [
  { label: "Dashboard", href: "/" },
  { label: "Agenda", href: "/agenda" },
  { label: "Accounts", href: "/accounts" },
  { label: "Trends", href: "/trends" },
] as const;

export default function VaultNav({ current }: { current: (typeof pages)[number]["href"] }) {
  return (
    <nav aria-label="Vault" className="flex flex-wrap gap-1 text-sm sm:gap-2">
      {pages.map(({ label, href }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={href === current ? "page" : undefined}
          className={href === current
            ? "rounded-md bg-sky-100 px-2 py-2 font-medium text-sky-900 sm:px-3"
            : "rounded-md px-2 py-2 font-medium text-sky-800 hover:bg-sky-50 sm:px-3"}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
