"use client";

import { useRef, useState } from "react";
import { Tx, useLang } from "@/components/language";
import { previewImportAction } from "@/lib/actions/admin-phase1";

export function ImportDrop({ stores, cityId }: { stores: { id: number; name: string }[]; cityId: number }) {
  const { t } = useLang();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  return (
    <form action={previewImportAction} className="space-y-3 rounded-2xl border border-dashed border-line bg-white p-3">
      <div className="flex flex-wrap gap-2">
        <select name="storeId" required defaultValue={stores.length === 1 ? String(stores[0].id) : ""} className="h-11 min-w-40 flex-1 rounded-lg border border-line px-2 text-base" aria-label={t("admin_import_store")}>
          <option value="">{t("admin_choose_store")}</option>
          {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
        <input type="hidden" name="cityId" value={cityId} />
      </div>
      <div
        className="rounded-xl border border-line bg-paper px-3 py-6 text-center text-sm"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (!file || !input.current) return;
          const transfer = new DataTransfer();
          transfer.items.add(file);
          input.current.files = transfer.files;
          setName(file.name);
        }}
      >
        <p className="font-semibold"><Tx k="admin_drop_file" /></p>
        <p className="mt-1 text-steel">{name || t("admin_or_choose_file")}</p>
        <input ref={input} name="file" type="file" required accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="mx-auto mt-3 block text-sm" onChange={(event) => setName(event.target.files?.[0]?.name || "")} />
      </div>
      <button className="h-11 rounded-lg bg-coral-dk px-4 font-medium text-white"><Tx k="admin_preview_import" /></button>
    </form>
  );
}
