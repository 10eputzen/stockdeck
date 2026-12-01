// ISIN → Kurssymbol: Krypto-Pseudo-ISINs von Trade Republic, sonst OpenFIGI und Yahoo.
import type { IsinResult } from "../types.ts";
import { figiBatch, resolveIsin } from "./yahoo.ts";
import { cryptoFromIsin } from "./crypto.ts";

export async function isins(chunk: string[]): Promise<IsinResult> {
  const figi = await figiBatch(chunk).catch(() => null);
  const found = await Promise.all(
    chunk.map(async (isin) => (await cryptoFromIsin(isin)) ?? (await resolveIsin(isin, figi?.get(isin) ?? []).catch(() => null))),
  );
  // Ohne OpenFIGI-Antwort (Limit erreicht) sind Fehlschläge nicht endgültig
  return { found, complete: figi !== null };
}
