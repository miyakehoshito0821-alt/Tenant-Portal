"use client";

import { Building2, LoaderCircle, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";

import type { ActionResult } from "@/domain/errors";
import type { PropertySummary } from "@/domain/repositories/properties";
import {
  parsePropertyInput,
  type PropertyFields as Errors,
  type PropertyInput,
} from "@/domain/schemas/property";

import { STAFF_PATHS } from "../paths";

import { Modal } from "./Modal";
import { PropertyFields } from "./PropertyFields";

// S-11 物件の一覧（画面設計書 S-11、モック #S-11）。登録はモーダルで行い、成功したらその物件の S-12 へ

type Create = (
  input: PropertyInput,
) => Promise<ActionResult<{ propertyId: string }>>;

const EMPTY: PropertyInput = {
  name: "",
  emergencyName: "",
  emergencyTel: "",
  officeName: "",
  officeTel: "",
};

// E-03 の反映状態（失敗があれば「失敗 n」、反映中があれば「反映中 n」、すべて反映済み、冊が無ければ「—」）
function BookSummary({ property }: { property: PropertySummary }) {
  if (property.failedCount > 0) {
    return (
      <span className="badge badge-fail">失敗 {property.failedCount}</span>
    );
  }
  if (property.processingCount > 0) {
    return (
      <span className="badge badge-busy">
        <LoaderCircle className="size-3 animate-spin" />
        反映中 {property.processingCount}
      </span>
    );
  }
  if (property.bookCount > 0) {
    return <span className="badge badge-ok">すべて反映済み</span>;
  }
  return <span className="text-fg-meta">—</span>;
}

export function PropertyList({
  result,
  create,
}: {
  // API-21 の結果
  result: ActionResult<PropertySummary[]>;
  // API-22（Server Action）
  create: Create;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const close = useCallback(() => setAdding(false), []);

  function open(id: string): void {
    router.push(`${STAFF_PATHS["S-11"]}/${id}`);
  }

  const items = result.ok ? result.data : null;

  return (
    <section id="S-11" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-xl font-bold" data-id="S-11.E-01">
            物件とマニュアル
          </h1>
          <button
            type="button"
            className="btn-primary"
            data-id="S-11.E-02"
            onClick={() => setAdding(true)}
          >
            <Building2 className="size-4" />
            物件を登録
          </button>
        </div>
        {!items ? (
          <div className="notice notice-error" data-id="S-11.E-05">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              物件を読み込めませんでした。時間をおいて、ページを読み込み直してください。
            </p>
          </div>
        ) : items.length === 0 ? (
          <div
            className="card p-8 text-center flex flex-col items-center gap-2"
            data-id="S-11.E-04"
          >
            <Building2 className="size-6 text-main-500" />
            <p className="font-bold">物件が登録されていません</p>
            <p className="text-sm text-fg-muted">
              「物件を登録」から始めてください。
            </p>
          </div>
        ) : (
          <div className="card overflow-x-auto">
            <table className="list-table" data-id="S-11.E-03">
              <thead>
                <tr>
                  <th>物件名</th>
                  <th>状態</th>
                  <th>テナント</th>
                  <th>マニュアル</th>
                  <th>反映状態</th>
                </tr>
              </thead>
              <tbody>
                {items.map((property) => (
                  <tr
                    key={property.id}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => open(property.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") open(property.id);
                    }}
                  >
                    <td className="font-bold">{property.name}</td>
                    <td>
                      {property.status === "active" ? (
                        <span className="badge badge-ok">有効</span>
                      ) : (
                        <span className="badge badge-off">
                          無効（受託終了）
                        </span>
                      )}
                    </td>
                    <td>{property.activeTenantCount} 社</td>
                    <td>{property.bookCount} 冊</td>
                    <td>
                      <BookSummary property={property} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && (
        <CreateDialog
          onClose={close}
          submit={async (input) => {
            const result = await create(input);
            if (result.ok) open(result.data.propertyId);
            else if (result.error.code === "E-UNAUTHENTICATED")
              router.refresh();
            return result;
          }}
        />
      )}
    </section>
  );
}

// E-06 登録モーダル
function CreateDialog({
  onClose,
  submit,
}: {
  onClose: () => void;
  submit: Create;
}) {
  const [values, setValues] = useState<PropertyInput>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sending) return;
    setFailed(false);
    const parsed = parsePropertyInput(values);
    if (!parsed.ok) {
      setErrors(parsed.fields);
      return;
    }
    setErrors({});
    setSending(true);
    try {
      const result = await submit(parsed.data);
      if (result.ok) return;
      if (result.error.code === "E-VALIDATION" && result.error.fields) {
        setErrors(result.error.fields);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal dataId="S-11.E-06" title="物件を登録" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        data-id="S-11.E-07"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
      >
        <PropertyFields
          idPrefix="np"
          values={values}
          errors={errors}
          onChange={(key, value) =>
            setValues((prev) => ({ ...prev, [key]: value }))
          }
          layout="stack"
        />
        <p className="text-xs text-fg-meta">
          緊急連絡先と管理会社の連絡先は、テナントが安全制約に当たる質問をしたときに表示されます。
        </p>
        {failed && (
          <div className="notice notice-error" data-id="S-11.E-09">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>保存できませんでした。もう一度お試しください。</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            やめる
          </button>
          <button
            type="submit"
            className="btn-primary"
            data-id="S-11.E-08"
            disabled={sending}
          >
            登録する
          </button>
        </div>
      </form>
    </Modal>
  );
}
