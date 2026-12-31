// The account a payment lands in by default (owner, 2026-12-11):
// - cash: the cash account of the person logged in (a driver collects into their own), else the shop's central
//   cash account (a cash account with no holder), else the cash account holding the most;
// - transfer: the bank account when the shop has one; with several, nothing is picked so the person chooses.
// Only accounts of the kind can take the money (2026-12-31; the API refuses the rest): with none, nothing is picked.
// The office's cash box when nobody holds it; else the cash account holding the most (a driver's small float
// is not the main till). Used for someone with no cash account of their own (ADMIN, office).
export function mainCash(cash) {
  return cash.find((a) => !a.holder_employee_id && !a.holder) || [...cash].sort((x, y) => Number(y.balance || 0) - Number(x.balance || 0))[0] || null;
}

export function accountForMethod(accounts, method, employeeId = null) {
  if (method === 'TRANSFER') {
    const banks = accounts.filter((a) => a.type === 'BANK');
    if (banks.length === 1) return banks[0].id;
    return null;
  }
  const cash = accounts.filter((a) => a.type === 'CASH');
  const own = employeeId ? cash.find((a) => a.holder_employee_id === employeeId) : null;
  return (own || mainCash(cash))?.id ?? null;
}

// The accounts a payment can land in: cash in a cash account, a transfer in a bank account
export const accountsFor = (accounts, method) => accounts.filter((a) => (a.type === 'BANK') === (method === 'TRANSFER'));

// Money going out may leave any account: the usual cash one, else whatever there is
export const accountToPayFrom = (accounts, employeeId = null) => accountForMethod(accounts, 'CASH', employeeId) ?? accounts[0]?.id ?? null;

// Switch to a matching account only when the one picked does not fit the method
export function fitsMethod(accounts, id, method) {
  const a = accounts.find((x) => x.id === id);
  return !!a && (a.type === 'CASH') === (method !== 'TRANSFER');
}
