import { readFile } from "node:fs/promises";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Statement } from "@/lib/statement";

/**
 * The statement as an A4 PDF.
 *
 * @react-pdf/renderer because it wraps long names and addresses by itself,
 * supports React 19, and runs on Vercel without a browser. The fonts are in
 * the repository (Noto Sans, open licence): the PDF built-in ones have no ₹.
 * The Devanagari one is there for names typed in Hindi.
 */
const font = (file: string) => path.join(process.cwd(), "assets", "fonts", file);
Font.register({
  family: "Noto",
  fonts: [
    { src: font("NotoSans-Regular.ttf") },
    { src: font("NotoSans-Bold.ttf"), fontWeight: 700 },
  ],
});
Font.register({
  family: "NotoDevanagari",
  fonts: [
    { src: font("NotoSansDevanagari-Regular.ttf") },
    { src: font("NotoSansDevanagari-Bold.ttf"), fontWeight: 700 },
  ],
});
// No hyphens inside names. Only a "word" too long for a line is broken.
Font.registerHyphenationCallback((word) => (word.length > 28 ? (word.match(/.{1,14}/gu) ?? [word]) : [word]));

// The brand tokens from app/globals.css; a PDF can't read CSS variables.
const INK = "#1e293b";
const MUTED = "#46536b";
const BLUE = "#046bd2";
const LINE = "#d5dde8";

/** The library can't read WebP, so this is a PNG made from carol-logo.webp. */
const loadLogo = () => readFile(path.join(process.cwd(), "public", "brand", "carol-logo.png"));

const s = StyleSheet.create({
  page: {
    fontFamily: ["Noto", "NotoDevanagari"] as unknown as string,
    fontSize: 10,
    color: INK,
    paddingTop: 40,
    paddingBottom: 40,
    paddingHorizontal: 40,
    lineHeight: 1.4,
  },
  bold: { fontWeight: 700 },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    borderBottomWidth: 2,
    borderBottomColor: BLUE,
    paddingBottom: 10,
    marginBottom: 14,
  },
  // Beside a long address, which wraps instead of pushing the date off.
  headLeft: { flex: 1, paddingRight: 20 },
  // The artwork is cropped mid-word, so the name is set as text beside it,
  // as everywhere else (components/nav/BrandLockup).
  logo: { width: 52, height: 52, marginRight: 12, alignSelf: "flex-start" },
  date: { flexShrink: 0 },
  brand: { fontSize: 20, fontWeight: 700, lineHeight: 1.2 },
  muted: { color: MUTED },
  section: { fontSize: 11, fontWeight: 700, marginTop: 14, marginBottom: 6 },
  row: { flexDirection: "row", marginBottom: 3 },
  label: { width: 120, color: MUTED, paddingRight: 8 },
  value: { flex: 1 },
  specs: { flexDirection: "row", flexWrap: "wrap" },
  spec: { width: "50%", flexDirection: "row", marginBottom: 3, paddingRight: 10 },
  totals: { flexDirection: "row", marginTop: 14, borderWidth: 1, borderColor: LINE },
  total: { flex: 1, padding: 8 },
  table: { borderWidth: 1, borderColor: LINE },
  tr: { flexDirection: "row", borderTopWidth: 1, borderTopColor: LINE },
  th: { backgroundColor: "#f0f5fa", borderTopWidth: 0, fontWeight: 700 },
  td: { padding: 5 },
  next: { marginTop: 14, padding: 8, backgroundColor: "#f0f5fa", flexDirection: "row" },
  thanks: { marginTop: 22, textAlign: "center", fontWeight: 700 },
});

const WIDTHS = ["23%", "9%", "18%", "18%", "18%", "14%"];

function Cells({ cells }: { cells: string[] }) {
  return cells.map((cell, i) => (
    <Text key={i} style={[s.td, { width: WIDTHS[i], textAlign: i >= 1 && i <= 4 ? "right" : "left" }]}>
      {cell}
    </Text>
  ));
}

function StatementDocument({ data, logo }: { data: Statement; logo?: Buffer }) {
  const { company } = data;
  // The first word in ink and the rest in blue, as the brand is set elsewhere.
  const [first, ...rest] = company.name.split(" ");
  return (
    <Document title="Payment statement" author={company.name} language="en-IN">
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt */}
          {logo ? <Image style={s.logo} src={{ data: logo, format: "png" }} /> : null}
          <View style={s.headLeft}>
            <Text style={s.brand}>
              {first} <Text style={{ color: BLUE }}>{rest.join(" ")}</Text>
            </Text>
            <Text style={s.muted}>Payment statement</Text>
            {company.phone ? <Text style={s.muted}>Phone: {company.phone}</Text> : null}
            {company.address ? <Text style={s.muted}>{company.address}</Text> : null}
          </View>
          <Text style={s.date}>Date: {data.date}</Text>
        </View>

        {data.client.map(([label, value]) => (
          <View key={label} style={s.row}>
            <Text style={s.label}>{label}</Text>
            <Text style={s.value}>{value}</Text>
          </View>
        ))}

        <Text style={s.section} minPresenceAhead={30}>
          Kitchen specifications
        </Text>
        {data.specs.length ? (
          <View style={s.specs}>
            {data.specs.map(([label, value]) => (
              <View key={label} style={s.spec}>
                <Text style={s.label}>{label}</Text>
                <Text style={s.value}>{value}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={s.muted}>To be finalised.</Text>
        )}

        <View style={s.totals} wrap={false}>
          {data.totals.map(([label, value]) => (
            <View key={label} style={s.total}>
              <Text style={s.muted}>{label}</Text>
              <Text style={{ fontSize: 13, fontWeight: 700 }}>{value}</Text>
            </View>
          ))}
        </View>

        <View wrap={false}>
          <Text style={s.section}>Payment schedule</Text>
          <View style={s.table}>
            <View style={[s.tr, s.th]}>
              <Cells cells={["Stage", "%", "Expected", "Received", "Balance", "Status"]} />
            </View>
            {data.stages.map((cells) => (
              <View key={cells[0]} style={s.tr}>
                <Cells cells={cells} />
              </View>
            ))}
            <View style={[s.tr, s.bold]}>
              <Cells cells={data.total} />
            </View>
          </View>
        </View>

        <View style={s.next} wrap={false}>
          <Text style={[s.label, s.bold, { color: INK }]}>Next payment due</Text>
          <Text style={s.value}>{data.nextDue}</Text>
        </View>

        {company.thanks ? <Text style={s.thanks}>{company.thanks}</Text> : null}
      </Page>
    </Document>
  );
}

/** A client still gets the statement when the logo is missing or can't be drawn. */
export async function renderStatement(data: Statement, readLogo: () => Promise<Buffer> = loadLogo) {
  try {
    return await renderToBuffer(<StatementDocument data={data} logo={await readLogo()} />);
  } catch (err) {
    console.error("[statement] made without the logo:", err instanceof Error ? err.message : err);
    return renderToBuffer(<StatementDocument data={data} />);
  }
}
