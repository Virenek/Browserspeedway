/** Adres przekaźnika gry online (`relay/`); bez niego kafelek Online jest wyłączony. */
export const RELAY = import.meta.env.VITE_RELAY_URL as string | undefined;
export const ONLINE = Boolean(RELAY);
