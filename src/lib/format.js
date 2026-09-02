export const shortAddress = (a) =>
  a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "unknown";

export const TIER_META = {
  none: { label: "No breach", color: "var(--ok)", sticker: "sticker--mint" },
  minor: { label: "Minor", color: "var(--warn)", sticker: "sticker--acid" },
  major: { label: "Major", color: "var(--flame)", sticker: "sticker--flame" },
  severe: { label: "Severe", color: "var(--bad)", sticker: "sticker--pink" },
};

export const STATUS_META = {
  OPEN: { label: "Awaiting the network", sticker: "sticker--violet" },
  UPHELD: { label: "Upheld", sticker: "sticker--flame" },
  REJECTED: { label: "Rejected", sticker: "sticker--mint" },
};

export const ECOSYSTEM_COLOR = {
  npm: "var(--flame)",
  pypi: "var(--violet)",
  crates: "var(--pink)",
  go: "var(--mint)",
  maven: "var(--acid)",
  nuget: "var(--acid)",
};

/** 0-100 -> a band label, matching the contract's own scoring guide. */
export function strengthBand(value) {
  const n = Number(value ?? 0);
  if (n <= 25) return { label: "Self-exempting", color: "var(--bad)" };
  if (n <= 50) return { label: "Vague", color: "var(--warn)" };
  if (n <= 75) return { label: "Usable", color: "var(--violet)" };
  return { label: "Precise", color: "var(--ok)" };
}

export function trustColor(score) {
  const n = Number(score ?? 0);
  if (n >= 85) return "var(--ok)";
  if (n >= 65) return "var(--violet)";
  if (n >= 45) return "var(--warn)";
  return "var(--bad)";
}

export const STAGE_COPY = {
  checking: "Checking whether this would be accepted…",
  signing: "Signing locally…",
  submitted: "Submitted, validators are picking it up",
  confirming: "Finalized, confirming what landed…",
  finalized: "Finalized on GenLayer",
};
