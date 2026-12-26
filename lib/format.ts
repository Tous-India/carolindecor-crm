// Indian digit grouping (lakh/crore): ₹1,50,000 rather than ₹150,000.
export function formatCurrency(amount: number) {
  // ₹1,000.50, never ₹1,000.5. Whole rupees stay without decimals.
  const decimals = Number.isInteger(amount) ? 0 : 2;
  const text = Math.abs(amount).toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${amount < 0 ? "-" : ""}₹${text}`;
}
