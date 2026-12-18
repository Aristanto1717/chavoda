import { applyLedgerEntry, getWallet, type LedgerEntryInput, type LedgerEntryResult } from "../ledgerService.js";

export interface WalletAdapter {
  getWallet(userId: string): Promise<FirebaseFirestore.DocumentData | null>;
  applyLedgerEntry(input: LedgerEntryInput): Promise<LedgerEntryResult>;
}

export const walletAdapter: WalletAdapter = {
  getWallet,
  applyLedgerEntry
};
