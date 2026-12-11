import type { PilotResponse } from "../../../contracts/v1/types.js";

export interface StoredReceipt {
  digest: string;
  receipt: PilotResponse;
}

type ReceiptWrite = { inserted: boolean; record: StoredReceipt };

export interface ReceiptStore {
  get(submissionId: string): StoredReceipt | undefined | Promise<StoredReceipt | undefined>;
  // The check and insert must be atomic across all callers of the store.
  putIfAbsent(submissionId: string, record: StoredReceipt): ReceiptWrite | Promise<ReceiptWrite>;
}

export class InMemoryReceiptStore implements ReceiptStore {
  private readonly records = new Map<string, StoredReceipt>();

  constructor(private readonly capacity = 4096) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError("Receipt capacity must be a positive integer");
  }

  get(submissionId: string): StoredReceipt | undefined {
    return this.records.get(submissionId);
  }

  putIfAbsent(submissionId: string, record: StoredReceipt): ReceiptWrite {
    const existing = this.records.get(submissionId);
    if (existing) return { inserted: false, record: existing };
    if (this.records.size >= this.capacity) {
      const oldest = this.records.keys().next();
      if (!oldest.done) this.records.delete(oldest.value);
    }
    this.records.set(submissionId, record);
    return { inserted: true, record };
  }
}
