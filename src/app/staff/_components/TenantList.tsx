"use client";

import {
  Check,
  CircleX,
  Copy,
  Info,
  RefreshCw,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition, type FormEvent } from "react";

import { formatJstDate } from "@/domain/datetime";
import type { ActionResult } from "@/domain/errors";
import type { PropertyOption } from "@/domain/repositories/properties";
import { parseTenantName } from "@/domain/schemas/tenant";
import type { IssuedCode, TenantListItem } from "@/domain/services/tenants";

import { STAFF_PATHS, handoffQuery } from "../paths";

import { Modal } from "./Modal";

// S-10 テナント（画面設計書 S-10、モック #S-10）。登録・再発行・無効化はモーダルで行い、成功したら表を読み直す。
// コードは登録・再発行の直後に 1 回だけ表示する（E-20 を閉じたら二度と表示できない）

const SAVE_ERROR = "保存できませんでした。もう一度お試しください。";

type Actions = {
  create: (input: {
    propertyId: string;
    name: string;
  }) => Promise<ActionResult<IssuedCode>>;
  reissue: (tenantId: string) => Promise<ActionResult<IssuedCode>>;
  deactivate: (tenantId: string) => Promise<ActionResult<{ tenantId: string }>>;
};

type Dialog =
  | { kind: "create" }
  | { kind: "reissue"; tenant: TenantListItem }
  | { kind: "deactivate"; tenant: TenantListItem }
  | { kind: "code"; issued: IssuedCode; reissued: boolean };

const STATUS_BADGE = {
  active: ["有効", "badge-ok"],
  inactive: ["無効", "badge-off"],
  property_inactive: ["物件が無効", "badge-off"],
} as const;

export function TenantList({
  options,
  filters,
  result,
  actions,
}: {
  options: PropertyOption[];
  filters: { property?: string };
  // API-17 の結果
  result: ActionResult<TenantListItem[]>;
  // API-18〜API-20（Server Action）
  actions: Actions;
}) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = useCallback(() => setDialog(null), []);

  function filterBy(property: string): void {
    startTransition(() => {
      router.replace(`${STAFF_PATHS["S-10"]}${handoffQuery({ property })}`);
    });
  }

  // 成功したら表を読み直す。ログインが切れていたら読み直してガードで S-05 へ
  function afterSave(result: ActionResult<unknown>): void {
    if (result.ok || result.error.code === "E-UNAUTHENTICATED") {
      router.refresh();
    }
  }

  const items = result.ok ? result.data : null;

  return (
    <section id="S-10" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-xl font-bold" data-id="S-10.E-01">
            テナント
          </h1>
          <button
            type="button"
            className="btn-primary"
            data-id="S-10.E-02"
            onClick={() => setDialog({ kind: "create" })}
          >
            <Users className="size-4" />
            テナントを登録
          </button>
        </div>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="field">
            <label className="field-label" htmlFor="s10-prop">
              物件
            </label>
            <select
              id="s10-prop"
              className="input min-w-56"
              data-id="S-10.E-03"
              value={filters.property ?? ""}
              onChange={(e) => filterBy(e.target.value)}
            >
              <option value="">すべての物件</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.status === "inactive" ? `${p.name}（無効）` : p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {loading ? (
          // 読込中: 表の位置に灰色の帯
          <div className="card p-6 flex flex-col gap-3">
            <div className="h-4 bg-main-100 rounded-ui w-1/2" />
            <div className="h-4 bg-main-100 rounded-ui" />
          </div>
        ) : !items ? (
          <div className="notice notice-error" data-id="S-10.E-06">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              テナントを読み込めませんでした。時間をおいて、ページを読み込み直してください。
            </p>
          </div>
        ) : items.length === 0 ? (
          <div
            className="card p-8 text-center flex flex-col items-center gap-2"
            data-id="S-10.E-05"
          >
            <Users className="size-6 text-main-500" />
            <p className="font-bold">
              この物件にはテナントが登録されていません
            </p>
            <p className="text-sm text-fg-muted">
              「テナントを登録」から登録すると、テナントコードが発行されます。
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-fg-meta">{items.length} 社</p>
            <div className="card overflow-x-auto">
              <table className="list-table" data-id="S-10.E-04">
                <thead>
                  <tr>
                    <th>テナント名</th>
                    <th>物件</th>
                    <th>状態</th>
                    <th>コードの発行日</th>
                    <th className="text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((tenant) => {
                    const [label, badge] = STATUS_BADGE[tenant.status];
                    return (
                      <tr key={tenant.id}>
                        <td className="font-bold">{tenant.name}</td>
                        <td>{tenant.propertyName}</td>
                        <td>
                          <span className={`badge ${badge}`}>{label}</span>
                        </td>
                        <td className="whitespace-nowrap">
                          {formatJstDate(tenant.codeIssuedAt)}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <RowActions
                            tenant={tenant}
                            onReissue={() =>
                              setDialog({ kind: "reissue", tenant })
                            }
                            onDeactivate={() =>
                              setDialog({ kind: "deactivate", tenant })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {dialog?.kind === "create" && (
        <CreateDialog
          options={options}
          onClose={close}
          submit={async (input) => {
            const result = await actions.create(input);
            afterSave(result);
            if (result.ok) {
              setDialog({ kind: "code", issued: result.data, reissued: false });
            }
            return result;
          }}
        />
      )}
      {dialog?.kind === "reissue" && (
        <ConfirmDialog
          dataId="S-10.E-15"
          title="テナントコードを再発行しますか"
          tenant={dialog.tenant}
          message={
            dialog.tenant.status === "active"
              ? "いまのコードはすぐに使えなくなります。このコードで入っているブラウザも、次のアクセスで新しいコードの入力を求められます。"
              : "新しいコードを発行し、このテナントを有効に戻します。"
          }
          confirm={{ dataId: "S-10.E-16", label: "再発行する", danger: false }}
          onClose={close}
          run={async () => {
            const result = await actions.reissue(dialog.tenant.id);
            afterSave(result);
            if (result.ok) {
              setDialog({ kind: "code", issued: result.data, reissued: true });
            }
            return result.ok;
          }}
        />
      )}
      {dialog?.kind === "deactivate" && (
        <ConfirmDialog
          dataId="S-10.E-17"
          title="このテナントを無効にしますか"
          tenant={dialog.tenant}
          message="退去したテナントに使います。このテナントのコードは使えなくなり、ポータルに入れなくなります。あとで再発行すると、もう一度有効にできます。"
          confirm={{ dataId: "S-10.E-18", label: "無効にする", danger: true }}
          onClose={close}
          run={async () => {
            const result = await actions.deactivate(dialog.tenant.id);
            afterSave(result);
            if (result.ok) setDialog(null);
            return result.ok;
          }}
        />
      )}
      {dialog?.kind === "code" && (
        <CodeDialog
          issued={dialog.issued}
          reissued={dialog.reissued}
          onClose={close}
        />
      )}
    </section>
  );
}

// E-07〜E-09。物件が無効なテナントは操作できない
function RowActions({
  tenant,
  onReissue,
  onDeactivate,
}: {
  tenant: TenantListItem;
  onReissue: () => void;
  onDeactivate: () => void;
}) {
  if (tenant.status === "property_inactive") {
    return <span className="text-xs text-fg-meta">操作できません</span>;
  }
  if (tenant.status === "inactive") {
    return (
      <button
        type="button"
        className="btn-secondary btn-sm"
        data-id="S-10.E-09"
        onClick={onReissue}
      >
        <RefreshCw className="size-4" />
        再発行して有効にする
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        className="btn-secondary btn-sm"
        data-id="S-10.E-07"
        onClick={onReissue}
      >
        <RefreshCw className="size-4" />
        再発行
      </button>{" "}
      <button
        type="button"
        className="btn-danger btn-sm"
        data-id="S-10.E-08"
        onClick={onDeactivate}
      >
        無効にする
      </button>
    </>
  );
}

// E-10 登録モーダル。無効な物件は選べない（R-08-5）
function CreateDialog({
  options,
  onClose,
  submit,
}: {
  options: PropertyOption[];
  onClose: () => void;
  submit: (input: {
    propertyId: string;
    name: string;
  }) => Promise<ActionResult<IssuedCode>>;
}) {
  const [propertyId, setPropertyId] = useState(
    options.find((p) => p.status === "active")?.id ?? "",
  );
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | undefined>();
  const [failure, setFailure] = useState<"inactive" | "save" | null>(null);
  const [sending, setSending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sending) return;
    setFailure(null);
    const parsed = parseTenantName(name);
    if (!parsed.ok) {
      setNameError(parsed.fields.name);
      return;
    }
    setNameError(undefined);
    setSending(true);
    try {
      const result = await submit({ propertyId, name: parsed.name });
      if (result.ok) return;
      if (result.error.code === "E-VALIDATION") {
        setNameError(result.error.fields?.name ?? result.error.message);
      } else if (result.error.code === "E-CONFLICT") {
        setFailure("inactive");
      } else {
        setFailure("save");
      }
    } catch {
      setFailure("save");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal dataId="S-10.E-10" title="テナントを登録" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
      >
        <div className="field">
          <label className="field-label" htmlFor="m-t-prop">
            物件<span className="req">必須</span>
          </label>
          <select
            id="m-t-prop"
            className="input"
            data-id="S-10.E-11"
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
          >
            {options.map((p) => (
              <option key={p.id} value={p.id} disabled={p.status !== "active"}>
                {p.status === "active"
                  ? p.name
                  : `${p.name}（無効のため登録できません）`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="m-t-name">
            テナント名<span className="req">必須</span>
          </label>
          <input
            id="m-t-name"
            className="input"
            data-id="S-10.E-12"
            placeholder="例: 株式会社サンプル"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={nameError ? true : undefined}
          />
          {nameError && (
            <p className="field-error" data-id="S-10.E-13">
              <CircleX className="size-4" />
              {nameError}
            </p>
          )}
        </div>
        {failure === "inactive" && (
          <p className="field-error" data-id="S-10.E-25">
            <CircleX className="size-4" />
            無効な物件にはテナントを登録できません
          </p>
        )}
        <p className="text-xs text-fg-meta">
          登録すると、テナントコードが発行されます。
        </p>
        {failure === "save" && <SaveError />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            やめる
          </button>
          <button
            type="submit"
            className="btn-primary"
            data-id="S-10.E-14"
            disabled={sending}
          >
            登録してコードを発行
          </button>
        </div>
      </form>
    </Modal>
  );
}

// E-15 再発行の確認・E-17 無効化の確認
function ConfirmDialog({
  dataId,
  title,
  tenant,
  message,
  confirm,
  onClose,
  run,
}: {
  dataId: string;
  title: string;
  tenant: TenantListItem;
  message: string;
  confirm: { dataId: string; label: string; danger: boolean };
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
    <Modal dataId={dataId} title={title} onClose={onClose}>
      <p className="text-sm">
        {tenant.name}（{tenant.propertyName}）
      </p>
      <p className="text-sm text-fg-muted">{message}</p>
      {failed && <SaveError />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          やめる
        </button>
        <button
          type="button"
          className={confirm.danger ? "btn-danger" : "btn-primary"}
          data-id={confirm.dataId}
          data-autofocus
          disabled={sending}
          onClick={() => void onConfirm()}
        >
          {confirm.label}
        </button>
      </div>
    </Modal>
  );
}

// E-20 コードの表示。閉じたらコードは二度と表示できない
function CodeDialog({
  issued,
  reissued,
  onClose,
}: {
  issued: IssuedCode;
  reissued: boolean;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard?.writeText(issued.code);
      setCopied(true);
    } catch {
      // 許可されない・使えないブラウザでは何もしない（コードは画面に出ているので手で写せる）
    }
  }

  return (
    <Modal
      dataId="S-10.E-20"
      title={
        reissued
          ? "テナントコードを再発行しました"
          : "テナントコードを発行しました"
      }
      onClose={onClose}
    >
      <p className="text-sm">{issued.tenantName}</p>
      <div
        className="card bg-main-100 p-4 flex items-center justify-between gap-3"
        data-id="S-10.E-21"
      >
        <span className="text-xl font-bold tracking-widest">{issued.code}</span>
        <button
          type="button"
          className="btn-secondary btn-sm"
          data-id="S-10.E-22"
          onClick={() => void copy()}
        >
          {copied ? (
            <>
              <Check className="size-4" />
              コピーしました
            </>
          ) : (
            <>
              <Copy className="size-4" />
              コピー
            </>
          )}
        </button>
      </div>
      <div className="notice">
        <Info className="size-4 shrink-0 mt-0.5" />
        <p>
          入居時の書類などでテナントにお渡しください。
          <b>この画面を閉じると、コードは二度と表示できません。</b>
          分からなくなったときは再発行してください。
          {reissued && "前のコードはすでに使えません。"}
        </p>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary"
          data-id="S-10.E-23"
          data-autofocus
          onClick={onClose}
        >
          閉じる
        </button>
      </div>
    </Modal>
  );
}

// E-24 保存のエラー（モーダルのボタンの上）
function SaveError() {
  return (
    <div className="notice notice-error" data-id="S-10.E-24">
      <TriangleAlert className="size-4 shrink-0 mt-0.5" />
      <p>{SAVE_ERROR}</p>
    </div>
  );
}
