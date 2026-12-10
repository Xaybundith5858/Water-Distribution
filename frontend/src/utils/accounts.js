// The account a payment lands in by default: a cash account for cash, a bank account for a transfer;
// any account when none of that kind exists. Every account stays selectable.
export function accountForMethod(accounts, method) {
  const wantCash = method !== 'TRANSFER';
  return (accounts.find((a) => (a.type === 'CASH') === wantCash) || accounts[0])?.id ?? null;
}

// Switch to a matching account only when the one picked does not fit the method
export function fitsMethod(accounts, id, method) {
  const a = accounts.find((x) => x.id === id);
  return !!a && (a.type === 'CASH') === (method !== 'TRANSFER');
}
