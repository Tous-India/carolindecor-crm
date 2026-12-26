import "server-only";
import { Payment } from "@/models/Payment";
import { Project } from "@/models/Project";
import { summarisePayments, todayInIndia } from "@/lib/payments";

/** Projects matching `filter` with their payment totals. Callers supply the caller's own scope. */
export async function projectsWithPayments(filter: Record<string, unknown>) {
  const projects = await Project.find(filter)
    .sort({ projectDate: -1 })
    .populate({
      path: "customer",
      select: "name phone owner city cityOther",
      populate: { path: "owner", select: "name email" },
    })
    .lean();
  const payments = await Payment.find(
    { project: { $in: projects.map((p) => p._id) }, cancelledAt: null },
    "project stage amount receivedOn"
  ).lean();
  const byProject = new Map<string, typeof payments>();
  for (const p of payments) {
    const key = String(p.project);
    const list = byProject.get(key);
    if (list) list.push(p);
    else byProject.set(key, [p]);
  }
  const today = todayInIndia();
  return projects.map((project) => {
    const own = byProject.get(String(project._id)) ?? [];
    return { project, payments: own, summary: summarisePayments(project, own, today) };
  });
}
