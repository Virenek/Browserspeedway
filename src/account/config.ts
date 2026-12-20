export const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
/** Bez adresu i klucza gra działa jak wcześniej, tylko bez kont. */
export const ENABLED = Boolean(URL_ && KEY);
