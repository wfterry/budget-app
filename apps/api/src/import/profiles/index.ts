import type { ImportProfile } from "@budget/shared";
import { boaCard } from "./boa-card.js";
import { chaseCard } from "./chase-card.js";
import { capitalOneChecking } from "./capital-one-checking.js";

const profiles: Record<string, ImportProfile> = {
  [capitalOneChecking.key]: capitalOneChecking,
  [boaCard.key]: boaCard,
  [chaseCard.key]: chaseCard,
};

export function getProfile(key: string): ImportProfile | undefined {
  return Object.hasOwn(profiles, key) ? profiles[key] : undefined;
}

/** Keys of every built-in profile; accounts reference these through the import_profile table. */
export function listProfileKeys(): string[] {
  return Object.keys(profiles);
}
