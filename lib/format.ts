// Indian digit grouping (lakh/crore): ₹1,50,000 rather than ₹150,000.
export function formatCurrency(amount: number) {
  return `₹${amount.toLocaleString("en-IN")}`;
}
