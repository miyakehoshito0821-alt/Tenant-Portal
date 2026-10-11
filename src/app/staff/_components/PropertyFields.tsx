"use client";

import { CircleX } from "lucide-react";

import type {
  PropertyFields as Errors,
  PropertyInput,
} from "@/domain/schemas/property";

// 物件の 5 項目（S-11.E-07 の登録フォームと S-12.E-08 の変更フォーム、モックの f()）。すべて必須で、エラーは項目直下

const FIELDS: {
  key: keyof PropertyInput;
  label: string;
  placeholder: string;
}[] = [
  { key: "name", label: "物件名", placeholder: "例: 品川 イーストタワー" },
  {
    key: "emergencyName",
    label: "緊急連絡先の名称",
    placeholder: "例: 防災センター（24 時間）",
  },
  {
    key: "emergencyTel",
    label: "緊急連絡先の電話番号",
    placeholder: "例: 03-0000-0000",
  },
  {
    key: "officeName",
    label: "管理会社の連絡先の名称",
    placeholder: "例: 三和ビルマネジメント 品川事務所（平日 9:00〜17:30）",
  },
  {
    key: "officeTel",
    label: "管理会社の電話番号",
    placeholder: "例: 03-0000-0000",
  },
];

function Field({
  id,
  label,
  value,
  placeholder,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
        <span className="req">必須</span>
      </label>
      <input
        id={id}
        className="input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error && (
        <p className="field-error">
          <CircleX className="size-4" />
          {error}
        </p>
      )}
    </div>
  );
}

export function PropertyFields({
  idPrefix,
  values,
  errors,
  onChange,
  layout,
}: {
  idPrefix: string;
  values: PropertyInput;
  errors: Errors;
  onChange: (key: keyof PropertyInput, value: string) => void;
  // stack: S-11 の登録（例のプレースホルダつき）、grid: S-12 の変更（物件名の下に 2 列）
  layout: "stack" | "grid";
}) {
  const fields = FIELDS.map((f) => (
    <Field
      key={f.key}
      id={`${idPrefix}-${f.key}`}
      label={f.label}
      value={values[f.key]}
      placeholder={layout === "stack" ? f.placeholder : undefined}
      error={errors[f.key]}
      onChange={(value) => onChange(f.key, value)}
    />
  ));
  if (layout === "stack") return <>{fields}</>;
  return (
    <>
      {fields[0]}
      <div className="grid sm:grid-cols-2 gap-4">{fields.slice(1)}</div>
    </>
  );
}
