// The account a payment lands in by default (owner, 2026-12-11):
// - cash: the cash account of the person logged in (a driver collects into their own), else the shop's central
//   cash account (a cash account with no holder), else any cash account;
// - transfer: the bank account when the shop has one; with several, nothing is picked so the person chooses.
// Every account stays selectable. With no account of the kind, the first account is offered.
export function accountForMethod(accounts, method, employeeId = null) {
  if (method === 'TRANSFER') {
    const banks = accounts.filter((a) => a.type === 'BANK');
    if (banks.length === 1) return banks[0].id;
    if (banks.length > 1) return null;
    return accounts[0]?.id ?? null;
  }
  const cash = accounts.filter((a) => a.type === 'CASH');
  const own = employeeId ? cash.find((a) => a.holder_employee_id === employeeId) : null;
  const central = cash.find((a) => !a.holder_employee_id);
  return (own || central || cash[0] || accounts[0])?.id ?? null;
}

// Switch to a matching account only when the one picked does not fit the method
export function fitsMethod(accounts, id, method) {
  const a = accounts.find((x) => x.id === id);
  return !!a && (a.type === 'CASH') === (method !== 'TRANSFER');
}
