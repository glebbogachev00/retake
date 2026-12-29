/**
 * The taste score's bench: eight everyday screens people ask an AI for, one line each.
 *
 * Fixed on purpose. The plain screen for each is made once from its brief and kept (see taste-score.ts), so from one
 * round to the next only the shaping changes, and "kept 6 of 8" means the same thing in round 9 as in round 1.
 * Changing a brief makes its screen a different one: give it a new id, so its plain screen is made fresh.
 */
export type Brief = { id: string; name: string; brief: string };

export const BENCH: Brief[] = [
  { id: "sign-in", name: "Sign-in", brief: "The sign-in screen of a project management app." },
  { id: "settings", name: "Settings", brief: "The settings page of a team chat app: profile, notifications and security." },
  { id: "booking", name: "Booking a table", brief: "The step of booking a table at a restaurant where you choose the day, the time and how many people." },
  { id: "dashboard", name: "Shop dashboard", brief: "The dashboard of a small online shop: today's sales, the orders to send and the stock running low." },
  { id: "empty-notes", name: "Notes, still empty", brief: "A notes app before the first note is written." },
  { id: "pricing", name: "Pricing", brief: "The pricing page of a photo editing app with three plans." },
  { id: "address-errors", name: "Address form with errors", brief: "A delivery address form just after the person pressed Continue with the postcode missing and the email mistyped." },
  { id: "inbox", name: "Support inbox", brief: "The inbox of a customer support tool: the list of conversations, with the open one beside it." },
];
