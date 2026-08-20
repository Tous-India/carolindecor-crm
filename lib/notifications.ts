import "server-only";
import { Types } from "mongoose";
import { Notification } from "@/models/Notification";
import { User } from "@/models/User";
import { sendNotificationEmail } from "@/lib/email";
import { DEFAULT_EMAIL_PREFERENCES } from "@/lib/emailPreferences";
import {
  NOTIFICATION_EMAIL_PREFERENCE,
  type NotificationType,
} from "@/lib/notificationTypes";

export type CreateNotificationInput = {
  recipient: string | Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  /** In-app route to the record, e.g. "/leads?lead=<id>". */
  link: string;
  /** The user whose action caused this. Omit for system-generated events. */
  createdBy?: string | Types.ObjectId | null;
};

function idOf(value: string | Types.ObjectId) {
  return String(value);
}

/**
 * Creates one in-app notification, then hands it to the email seam if the
 * recipient's preferences allow it.
 *
 * Two rules are enforced here rather than at every call site:
 *  - Nobody is ever notified about their own action.
 *  - A failure to notify never fails the action that triggered it. Assigning
 *    a lead must not 500 because the notification write did.
 */
export async function createNotification(input: CreateNotificationInput) {
  const { recipient, type, title, body, link, createdBy = null } = input;

  if (createdBy && idOf(recipient) === idOf(createdBy)) return null;

  try {
    const notification = await Notification.create({
      recipient,
      type,
      title,
      body,
      link,
      createdBy,
    });

    const preferenceKey = NOTIFICATION_EMAIL_PREFERENCE[type];
    if (preferenceKey) {
      const user = await User.findById(recipient, "email emailPreferences").lean();
      if (user?.email) {
        const prefs = {
          ...DEFAULT_EMAIL_PREFERENCES,
          ...((user.emailPreferences as Record<string, boolean> | undefined) ?? {}),
        };
        if (prefs[preferenceKey]) {
          await sendNotificationEmail({ to: user.email, title, body, link });
        }
      }
    }

    return notification;
  } catch (err) {
    console.error("[notifications] failed to create notification:", err);
    return null;
  }
}

/** Fan-out helper — deduplicates recipients and skips the actor. */
export async function createNotifications(
  recipients: (string | Types.ObjectId)[],
  input: Omit<CreateNotificationInput, "recipient">
) {
  const unique = [...new Set(recipients.map(idOf))];
  return Promise.all(unique.map((recipient) => createNotification({ ...input, recipient })));
}

/**
 * Every admin — the audience for conversions and completed service requests.
 * Removal from the team is a hard delete, so existence is the only filter
 * needed; a "pending" admin still gets notified and sees them on first login.
 */
export async function adminIds(): Promise<string[]> {
  const admins = await User.find({ role: "admin" }, "_id").lean();
  return admins.map((a) => String(a._id));
}
