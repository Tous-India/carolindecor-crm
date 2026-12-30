import {
  CheckCheck,
  ExternalLink,
  Eye,
  Flame,
  MessageCircle,
  Pencil,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import type { RowAction } from "@/components/RowActionsMenu";
import type { CustomerClient, LeadClient } from "@/lib/types";
import type { MessageSentMark } from "@/lib/messageSent";
import { whatsappUrl } from "@/lib/whatsapp";

/**
 * The action list for a lead or a customer, in one place.
 *
 * The table row's kebab menu and the detail modal's header offer the same
 * actions with the same permission rules; built twice they would drift, and
 * the drift would be silent — a menu missing "Convert" is not an error, just
 * a worse product.
 *
 * The two callers differ only in presentation (a dropdown vs a row of
 * buttons) and in whether "View" belongs: the modal is already the view.
 *
 * Actions the caller hasn't wired up, or the user lacks permission for, are
 * omitted rather than disabled — a menu of things you can't do is worse than
 * a short menu.
 */

/** Separate from "WhatsApp" above it: that opens a chat, this is a person saying a message went. */
function messageSentAction<T extends MessageSentMark>(record: T, onSelect: (record: T) => void): RowAction {
  return {
    key: "messageSent",
    label: record.messageSentAt ? "Undo message sent" : "Mark message sent",
    icon: CheckCheck,
    onSelect: () => onSelect(record),
  };
}

export function buildLeadActions({
  lead,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onLogCall,
  onWhatsApp,
  onToggleHot,
  onConvert,
  onViewCustomer,
  onToggleSpam,
  onToggleMessageSent,
}: {
  lead: LeadClient;
  canDelete: boolean;
  /** Omitted by the detail modal — you are already looking at the record. */
  onView?: (leadId: string) => void;
  onEdit: (lead: LeadClient) => void;
  onDelete: (lead: LeadClient) => void;
  onLogCall?: (lead: LeadClient) => void;
  /** Dropped for a number WhatsApp can't open. */
  onWhatsApp?: (lead: LeadClient) => void;
  onToggleHot: (lead: LeadClient) => void;
  onConvert?: (lead: LeadClient) => void;
  onViewCustomer?: (customerId: string) => void;
  /** Omitted for users who can't edit the lead. */
  onToggleSpam?: (lead: LeadClient) => void;
  /** Omitted for users who can't edit the lead. */
  onToggleMessageSent?: (lead: LeadClient) => void;
}): RowAction[] {
  const items: RowAction[] = [];

  if (onView) {
    items.push({ key: "view", label: "View", icon: Eye, onSelect: () => onView(lead._id) });
  }

  items.push(
    { key: "edit", label: "Edit", icon: Pencil, onSelect: () => onEdit(lead) },
    {
      key: "hot",
      label: lead.isHot ? "Remove hot" : "Mark as hot",
      icon: Flame,
      active: lead.isHot,
      onSelect: () => onToggleHot(lead),
    }
  );

  if (onLogCall && lead.phone) {
    items.push({ key: "call", label: "Log call", icon: Phone, onSelect: () => onLogCall(lead) });
  }

  if (onWhatsApp && whatsappUrl(lead.phone)) {
    items.push({
      key: "whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      onSelect: () => onWhatsApp(lead),
    });
  }

  if (onToggleMessageSent) items.push(messageSentAction(lead, onToggleMessageSent));

  // A spam lead can't be converted (the server refuses) — it has to be put
  // back with "Not spam" first, so Convert isn't offered until then. The same
  // goes for a lead with no mobile, unless it is already a customer.
  if (onConvert && !lead.isSpam && (lead.phone || lead.convertedCustomerId)) {
    // An already-converted lead offers the link to its customer instead.
    items.push(
      lead.convertedCustomerId
        ? {
            key: "linked",
            label: "View linked customer",
            icon: ExternalLink,
            onSelect: () => onViewCustomer?.(lead.convertedCustomerId!),
          }
        : {
            key: "convert",
            label: "Convert to customer",
            icon: UserCheck,
            onSelect: () => onConvert(lead),
          }
    );
  }

  // A converted lead is a customer, not spam, so it's never offered there.
  if (onToggleSpam && (lead.isSpam || !lead.convertedCustomerId)) {
    items.push({
      key: "spam",
      label: lead.isSpam ? "Not spam" : "Mark as spam",
      icon: lead.isSpam ? ShieldCheck : ShieldAlert,
      onSelect: () => onToggleSpam(lead),
    });
  }

  if (canDelete) {
    items.push({
      key: "delete",
      label: "Delete",
      icon: Trash2,
      danger: true,
      onSelect: () => onDelete(lead),
    });
  }

  return items;
}

export function buildCustomerActions({
  customer,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onLogCall,
  onWhatsApp,
  onToggleMessageSent,
}: {
  customer: CustomerClient;
  canDelete: boolean;
  onView?: (customerId: string) => void;
  onEdit: (customer: CustomerClient) => void;
  onDelete: (customer: CustomerClient) => void;
  onLogCall?: (customer: CustomerClient) => void;
  /** Dropped for a number WhatsApp can't open. */
  onWhatsApp?: (customer: CustomerClient) => void;
  /** Omitted for users who can't edit the customer. */
  onToggleMessageSent?: (customer: CustomerClient) => void;
}): RowAction[] {
  const items: RowAction[] = [];

  if (onView) {
    items.push({ key: "view", label: "View", icon: Eye, onSelect: () => onView(customer._id) });
  }

  items.push({ key: "edit", label: "Edit", icon: Pencil, onSelect: () => onEdit(customer) });

  if (onLogCall) {
    items.push({
      key: "call",
      label: "Log call",
      icon: Phone,
      onSelect: () => onLogCall(customer),
    });
  }

  if (onWhatsApp && whatsappUrl(customer.phone)) {
    items.push({
      key: "whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      onSelect: () => onWhatsApp(customer),
    });
  }

  if (onToggleMessageSent) items.push(messageSentAction(customer, onToggleMessageSent));

  if (canDelete) {
    items.push({
      key: "delete",
      label: "Delete",
      icon: Trash2,
      danger: true,
      onSelect: () => onDelete(customer),
    });
  }

  return items;
}
