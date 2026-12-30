/**
 * What the website's "I'm Interested In" answers mean here.
 *
 * Its dropdown is coarser than the CRM's fourteen layouts, and deliberately
 * so — someone filling in a contact form has not chosen between an L-shape
 * and an island yet.
 *
 * So it only maps where the answer is unambiguous. "Modular Kitchen" tells
 * you nothing about WHICH kitchen, and guessing one would put a fact in the
 * record that the customer never said. The raw answer goes in the activity
 * note instead, where it reads as what it is: something they mentioned, for
 * the salesperson to firm up on the call.
 *
 * The values here are protected in the list editor: see PROTECTED_VALUES.
 */
export const INTAKE_INTERESTS: Record<string, string[]> = {
  "TV Unit / Vanity": ["TV Unit", "Bathroom Vanity"],
};
