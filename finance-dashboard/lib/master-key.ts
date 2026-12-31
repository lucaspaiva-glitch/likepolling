// Like Polling's "master key" checklist for a future sale: one row per account.
// Metadata only. Never put a password, API key, token, 2FA seed or recovery code in this file:
// `recovery` names WHERE the codes are kept, never the codes themselves.

export type Owner = "company" | "personal" | "unknown";
export type AccountType = "Team" | "Personal" | "Not verified" | "Asset";
export type Handover = "Ready" | "Needs doc";

export interface MasterKeyAccount {
  service: string;
  use: string;
  owner: Owner;
  type: AccountType;
  note?: string;
  vaultVendor?: string; // Like Polling vendor name in Vault, to read its real costs
  costNote?: string; // when Vault has no charges for this account
  recovery: string; // location label only, e.g. "Password manager" or "Not recorded yet"
  handover: Handover;
  canceled?: string; // month the subscription was canceled, e.g. "December 2026"; left out of the checklist counts
}

export const NOT_RECORDED = "Not recorded yet";

export const masterKeyAccounts: MasterKeyAccount[] = [
  {
    service: "GitHub",
    use: "Site code, Vault code and scheduled jobs",
    owner: "unknown",
    type: "Personal",
    note: "Repo sits on a personal user account, not an organization.",
    vaultVendor: "GitHub",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Vercel",
    use: "Hosts likepolling.com and Vault",
    owner: "company",
    type: "Team",
    note: "Team “like-polling”, Pro plan. Vault is hosted in the same team.",
    vaultVendor: "Vercel",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Supabase",
    use: "Like Polling database",
    owner: "unknown",
    type: "Team",
    note: "Organization “Like Polling”, Pro plan.",
    vaultVendor: "Supabase",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Gumroad",
    use: "Sells Pocket Bot web app editions",
    owner: "company",
    type: "Personal",
    note: "Single creator account; Gumroad has no team accounts.",
    costNote: "No monthly bill; Gumroad keeps its fees from each sale.",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Pocket Bot release signing",
    use: "Android update keystore and live buyer builds",
    owner: "unknown",
    type: "Asset",
    note: "Keystore like-polling-pocket-bot.jks · alias like-polling-release · SHA-256 c323 90cf 1398 2f84 ac9e d6a1 fcf2 9c5e 11a0 9145 4a69 5da8 0439 1d11 ba06 fb65. Passwords are never stored in Vault or code. Native installers were removed from Gumroad; Pocket Bot is currently web-app only. Keystore and signing asset stay on standby until native builds resume.",
    costNote: "No monthly bill; signing asset, no vendor charge.",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Google Cloud / Gemini",
    use: "Gemini and YouTube API keys",
    owner: "unknown",
    type: "Not verified",
    vaultVendor: "Google Cloud",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Devin",
    use: "Runs Carlos, Arnold, Alan and Victor",
    owner: "unknown",
    type: "Not verified",
    note: "Carlos owns the Website, Pocket Bots, marketing and content; Arnold owns CFO, Vault, analytics and structure; Alan owns sound and music; Victor is the read-only red-team critic.",
    vaultVendor: "Devin (Cognition)",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Domain registrar",
    use: "likepolling.com",
    owner: "unknown",
    type: "Not verified",
    note: "Squarespace Domains; renews Apr 28, 2027.",
    vaultVendor: "Domain",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Company email",
    use: "@likepolling.com mailboxes",
    owner: "unknown",
    type: "Not verified",
    note: "Mail runs on Google servers (Google Workspace).",
    costNote: "No bill matched in Vault.",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "PayPal",
    use: "Receives Gumroad payouts",
    owner: "unknown",
    type: "Not verified",
    costNote: "No bill in Vault.",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Chrome Web Store",
    use: "Developer account for the Chrome extension",
    owner: "unknown",
    type: "Not verified",
    vaultVendor: "Chrome Web Store",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
  {
    service: "Poke",
    use: "Billed to Like Polling in Vault",
    canceled: "December 2026",
    owner: "unknown",
    type: "Not verified",
    vaultVendor: "Poke",
    recovery: NOT_RECORDED,
    handover: "Needs doc",
  },
];

export const OWNER_LABEL: Record<Owner, string> = {
  company: "Company (@likepolling.com)",
  personal: "Needs company email",
  unknown: "Not verified",
};
