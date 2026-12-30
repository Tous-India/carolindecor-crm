"use client";

import { SelectField, toOptions } from "@/components/SelectField";
import { RequiredMark } from "@/components/RequiredMark";
import { useLists } from "@/components/providers/SettingsProvider";
import { formValues } from "@/lib/lists";
import { CITY_OTHER, SECTOR_OTHER } from "@/lib/constants";
import { formatCurrency } from "@/lib/format";
import { cityLabel, sectorLabel } from "@/lib/recordFields";
import type { SiteFields as SiteRecord } from "@/lib/types";

/**
 * The site, referral and value fields, shared by the lead and customer forms
 * and by the two detail views, so a field added here appears in all four.
 */

export const EMPTY_SITE_FORM = {
  address: "",
  sector: "",
  sectorOther: "",
  city: "",
  cityOther: "",
  architect: "",
  referredBy: "",
  quotationValue: "",
  finalDealValue: "",
};
export type SiteForm = typeof EMPTY_SITE_FORM;

export function siteFormFrom(record: SiteRecord): SiteForm {
  return {
    address: record.address ?? "",
    sector: record.sector ?? "",
    sectorOther: record.sectorOther ?? "",
    city: record.city ?? "",
    cityOther: record.cityOther ?? "",
    architect: record.architect ?? "",
    referredBy: record.referredBy ?? "",
    quotationValue: record.quotationValue?.toString() ?? "",
    finalDealValue: record.finalDealValue?.toString() ?? "",
  };
}

const inputClass =
  "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const labelClass = "block text-sm font-medium text-ink";

/** Renders grid cells — the caller supplies the two-column grid. */
export function SiteFieldInputs({
  idPrefix,
  form,
  onChange,
  dealValueRequired = false,
}: {
  idPrefix: string;
  form: SiteForm;
  onChange: (patch: Partial<SiteForm>) => void;
  /** The lead is being moved to Won, which needs the value. */
  dealValueRequired?: boolean;
}) {
  const lists = useLists();
  function text(
    key: keyof SiteForm,
    label: string,
    opts: { money?: boolean; required?: boolean; placeholder?: string; wide?: boolean; maxLength?: number } = {}
  ) {
    const id = `${idPrefix}-${key}`;
    return (
      <div className={opts.wide ? "col-span-2" : undefined}>
        <label htmlFor={id} className={labelClass}>
          {label}
          {opts.required && <RequiredMark />}
        </label>
        <input
          id={id}
          value={form[key]}
          required={opts.required}
          maxLength={opts.maxLength}
          placeholder={opts.placeholder}
          // Text, not number: a number field drops "3,90,000" silently and
          // changes the figure when the page is scrolled over it.
          inputMode={opts.money ? "decimal" : undefined}
          onChange={(e) => onChange({ [key]: e.target.value })}
          className={`${inputClass} ${opts.money ? "font-mono" : ""}`}
        />
      </div>
    );
  }

  return (
    <>
      {text("address", "Address", { wide: true, maxLength: 500 })}
      <div>
        <label className={labelClass}>Sector / Society</label>
        <div className="mt-1">
          <SelectField
            ariaLabel="Sector / society"
            value={form.sector}
            onValueChange={(sector) => onChange({ sector })}
            options={[{ value: "", label: "Not set" }, ...toOptions(formValues(lists, "sector", form.sector))]}
            triggerClassName="h-10"
          />
        </div>
      </div>
      <div>
        <label className={labelClass}>City</label>
        <div className="mt-1">
          <SelectField
            ariaLabel="City"
            value={form.city}
            onValueChange={(city) => onChange({ city })}
            options={[{ value: "", label: "Not set" }, ...toOptions(formValues(lists, "city", form.city))]}
            triggerClassName="h-10"
          />
        </div>
      </div>
      {form.sector === SECTOR_OTHER &&
        text("sectorOther", "Which sector / society?", { maxLength: 120 })}
      {form.city === CITY_OTHER && text("cityOther", "Which city?", { maxLength: 120 })}
      {text("architect", "Architect", { maxLength: 120 })}
      {text("referredBy", "Referred By", { maxLength: 120 })}
      {text("quotationValue", "Quotation Value (₹)", { money: true })}
      {text("finalDealValue", "Final Deal Value (₹)", { money: true, required: dealValueRequired })}
    </>
  );
}

export function DetailField({
  label,
  value,
  mono,
  wide,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <p className="text-xs text-ink-secondary">{label}</p>
      <div className={`break-words text-ink ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  );
}

export function SiteDetails({ record }: { record: SiteRecord }) {
  const money = (v?: number | null) => (v == null ? "-" : formatCurrency(v));
  return (
    <>
      <DetailField label="Address" value={record.address || "-"} wide />
      <DetailField label="Sector / Society" value={sectorLabel(record) || "-"} />
      <DetailField label="City" value={cityLabel(record) || "-"} />
      <DetailField label="Architect" value={record.architect || "-"} />
      <DetailField label="Referred By" value={record.referredBy || "-"} />
      <DetailField label="Quotation Value" value={money(record.quotationValue)} mono />
      <DetailField label="Final Deal Value" value={money(record.finalDealValue)} mono />
    </>
  );
}
