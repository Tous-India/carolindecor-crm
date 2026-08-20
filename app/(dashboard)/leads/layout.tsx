export default function LeadsLayout({ children }: { children: React.ReactNode }) {
  // The floating "Add Lead" button used to live here so it persisted across
  // /leads and /leads/followups. It was removed: it floated over the table's
  // last column and collided with the bulk action bar's right-hand controls.
  // /leads keeps its header button; see the note in AddLeadModal about the
  // dropped "fab" variant.
  return <div className="space-y-4">{children}</div>;
}
