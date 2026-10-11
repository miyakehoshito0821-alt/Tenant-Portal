"use client";

import { ChevronLeft, Power, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";

import type { ActionResult } from "@/domain/errors";
import {
  parsePropertyInput,
  type PropertyFields as Errors,
  type PropertyInput,
} from "@/domain/schemas/property";
import type { PropertyDetail } from "@/domain/services/properties";

import { STAFF_PATHS } from "../paths";

import { BookManager, type BookActions, type IngestParts } from "./BookManager";
import { openPdf, postPage } from "./ingest-client";
import { Modal } from "./Modal";
import { PropertyFields } from "./PropertyFields";

// S-12 物件の詳細（画面設計書 S-12、モック #S-12）。マニュアルの部分は BookManager

const SAVE_ERROR = "保存できませんでした。もう一度お試しください。";

type Actions = BookActions & {
  update: (
    propertyId: string,
    input: PropertyInput,
  ) => Promise<ActionResult<{ propertyId: string }>>;
  deactivate: (
    propertyId: string,
  ) => Promise<ActionResult<{ propertyId: string }>>;
};

function SaveError() {
  return (
    <div className="notice notice-error" data-id="S-12.E-31">
      <TriangleAlert className="size-4 shrink-0 mt-0.5" />
      <p>{SAVE_ERROR}</p>
    </div>
  );
}

const REAL_INGEST: IngestParts = { open: openPdf, sendPage: postPage };

export function PropertyDetailView({
  detail,
  actions,
  ingest = REAL_INGEST,
}: {
  // API-23 の結果。null は読み込めない・存在しない（E-16）
  detail: PropertyDetail | null;
  // API-24〜API-28・API-32（Server Action）
  actions: Actions;
  // PDF.js と API-31 の送信（テストでは偽物）
  ingest?: IngestParts;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const closeConfirm = useCallback(() => setConfirming(false), []);

  // 成功したら読み直す。ログインが切れていたら読み直してガードで S-05 へ
  function afterSave(result: ActionResult<unknown>): void {
    if (result.ok || result.error.code === "E-UNAUTHENTICATED") {
      router.refresh();
    }
  }

  const property = detail?.property;
  const active = property?.status === "active";

  return (
    <section id="S-12" className="p-6 lg:p-8">
      <div className="flex flex-col gap-6 max-w-[1100px]">
        <Link
          href={STAFF_PATHS["S-11"]}
          className="btn-ghost self-start"
          data-id="S-12.E-01"
        >
          <ChevronLeft className="size-4" />
          物件の一覧に戻る
        </Link>
        {property ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-bold" data-id="S-12.E-02">
                {property.name}
              </h1>
              <span data-id="S-12.E-03">
                {active ? (
                  <span className="badge badge-ok">有効</span>
                ) : (
                  <span className="badge badge-off">無効（受託終了）</span>
                )}
              </span>
            </div>

            <div className="card p-5 flex flex-col gap-4" data-id="S-12.E-04">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold">物件の情報</h2>
                {active && !editing && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    data-id="S-12.E-05"
                    onClick={() => setEditing(true)}
                  >
                    変更する
                  </button>
                )}
              </div>
              {editing ? (
                <EditForm
                  initial={property}
                  onCancel={() => setEditing(false)}
                  submit={async (input) => {
                    const result = await actions.update(property.id, input);
                    afterSave(result);
                    if (result.ok) setEditing(false);
                    return result;
                  }}
                />
              ) : (
                <dl className="grid sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-3 text-sm">
                  <dt className="text-fg-meta">緊急連絡先</dt>
                  <dd data-id="S-12.E-06">
                    {property.emergencyName}
                    <br />
                    <b className="text-md">{property.emergencyTel}</b>
                  </dd>
                  <dt className="text-fg-meta">管理会社の連絡先</dt>
                  <dd data-id="S-12.E-07">
                    {property.officeName}
                    <br />
                    <b className="text-md">{property.officeTel}</b>
                  </dd>
                  <dt className="text-fg-meta col-span-full text-xs">
                    この 2
                    つは、テナントが安全制約に当たる質問をしたときに、断りの文と一緒に表示されます。
                  </dt>
                </dl>
              )}
            </div>

            <BookManager
              propertyId={property.id}
              active={active}
              books={detail.books}
              actions={actions}
              ingest={ingest}
            />

            {active && (
              <div
                className="card p-5 flex flex-wrap items-center justify-between gap-3"
                data-id="S-12.E-14"
              >
                <div className="text-sm">
                  <p className="font-bold">この物件を無効にする</p>
                  <p className="text-fg-muted">
                    管理の受託が終わったときに使います。この物件のテナントコードはすべて使えなくなります。質問と引き継ぎの履歴は残ります。
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  data-id="S-12.E-15"
                  onClick={() => setConfirming(true)}
                >
                  <Power className="size-4" />
                  無効にする
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="notice notice-error" data-id="S-12.E-16">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              物件を読み込めませんでした。一覧に戻って、もう一度開いてください。
            </p>
          </div>
        )}
      </div>
      {confirming && property && (
        <DeactivateDialog
          name={property.name}
          tenantCount={property.activeTenantCount}
          onClose={closeConfirm}
          run={async () => {
            const result = await actions.deactivate(property.id);
            afterSave(result);
            if (result.ok) setConfirming(false);
            return result.ok;
          }}
        />
      )}
    </section>
  );
}

// E-08 物件情報の変更フォーム（現在の値が入る）
function EditForm({
  initial,
  onCancel,
  submit,
}: {
  initial: PropertyInput;
  onCancel: () => void;
  submit: (
    input: PropertyInput,
  ) => Promise<ActionResult<{ propertyId: string }>>;
}) {
  const [values, setValues] = useState<PropertyInput>({
    name: initial.name,
    emergencyName: initial.emergencyName,
    emergencyTel: initial.emergencyTel,
    officeName: initial.officeName,
    officeTel: initial.officeTel,
  });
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
    <form
      className="flex flex-col gap-4"
      data-id="S-12.E-08"
      onSubmit={(e) => void onSubmit(e)}
      noValidate
    >
      <PropertyFields
        idPrefix="pf"
        values={values}
        errors={errors}
        onChange={(key, value) =>
          setValues((prev) => ({ ...prev, [key]: value }))
        }
        layout="grid"
      />
      {failed && <SaveError />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          やめる
        </button>
        <button
          type="submit"
          className="btn-primary"
          data-id="S-12.E-19"
          disabled={sending}
        >
          保存する
        </button>
      </div>
    </form>
  );
}

// E-20 無効化の確認
function DeactivateDialog({
  name,
  tenantCount,
  onClose,
  run,
}: {
  name: string;
  tenantCount: number;
  onClose: () => void;
  // 成功したら true
  run: () => Promise<boolean>;
}) {
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);

  async function onConfirm(): Promise<void> {
    if (sending) return;
    setFailed(false);
    setSending(true);
    try {
      if (!(await run())) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      dataId="S-12.E-20"
      title="この物件を無効にしますか"
      onClose={onClose}
    >
      <p className="text-sm font-bold">{name}</p>
      <p className="text-sm text-fg-muted">
        この物件のテナント {tenantCount}{" "}
        社のテナントコードが、すべて使えなくなります。質問と引き継ぎの履歴は残り、「引き継ぎ」「答えられなかった質問」で引き続き見られます。元に戻す操作はありません。
      </p>
      {failed && <SaveError />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          やめる
        </button>
        <button
          type="button"
          className="btn-danger"
          data-id="S-12.E-21"
          data-autofocus
          disabled={sending}
          onClick={() => void onConfirm()}
        >
          無効にする
        </button>
      </div>
    </Modal>
  );
}
