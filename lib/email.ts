import "server-only";

export async function sendPasswordResetEmail(to: string, resetLink: string) {
  // TODO: replace this stub with a real Resend send call once the Resend
  // package and RESEND_API_KEY are wired up, e.g.:
  //   const resend = new Resend(process.env.RESEND_API_KEY);
  //   await resend.emails.send({
  //     from: "Carol InDecor <no-reply@yourdomain.com>",
  //     to,
  //     subject: "Reset your Carol InDecor password",
  //     html: `<p>Click <a href="${resetLink}">here</a> to reset your password. This link expires in 1 hour.</p>`,
  //   });
  console.log(`[email stub] Password reset link for ${to}: ${resetLink}`);
}

/**
 * The single seam where notification email gets attached.
 *
 * lib/notifications.ts calls this after every in-app notification whose type
 * maps to an enabled email preference. Nothing else in the app decides
 * whether to send — recipient resolution, self-notify suppression, and the
 * preference check all happen upstream, so switching email on is replacing
 * the console.log below with a Resend call and nothing more:
 *
 *   const resend = new Resend(process.env.RESEND_API_KEY);
 *   await resend.emails.send({
 *     from: "Carol InDecor <no-reply@yourdomain.com>",
 *     to,
 *     subject: title,
 *     html: `<p>${body}</p><p><a href="${appUrl(link)}">Open in Carol InDecor</a></p>`,
 *   });
 *
 * `link` is an in-app path (e.g. "/leads?lead=abc123"); a real send needs to
 * absolutise it against NEXTAUTH_URL.
 */
export async function sendNotificationEmail({
  to,
  title,
  body,
  link,
}: {
  to: string;
  title: string;
  body: string;
  link: string;
}) {
  console.log(`[email stub] Notification for ${to}: ${title} — ${body} (${link})`);
}
