export const LEAD_CREATED_EVENT = "carol-indecor:lead-created";

export function emitLeadCreated() {
  window.dispatchEvent(new CustomEvent(LEAD_CREATED_EVENT));
}

export function onLeadCreated(handler: () => void) {
  window.addEventListener(LEAD_CREATED_EVENT, handler);
  return () => window.removeEventListener(LEAD_CREATED_EVENT, handler);
}
