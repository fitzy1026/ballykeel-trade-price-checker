// Reads the :id in an address. Digits only, and small enough for the database,
// so "1e3", "1.0" and a 20-digit number are all refused. Returns null if not.
export const idFrom = (text: string | undefined): number | null =>
  /^[1-9]\d{0,8}$/.test(text ?? '') ? Number(text) : null;
