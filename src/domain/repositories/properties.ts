import { db } from "./db";

export type Property = {
  id: string;
  name: string;
  emergencyName: string;
  emergencyTel: string;
  officeName: string;
  officeTel: string;
  status: "active" | "inactive";
};

type PropertyRow = {
  id: string;
  name: string;
  emergency_name: string;
  emergency_tel: string;
  office_name: string;
  office_tel: string;
  status: "active" | "inactive";
};

// T-01 を id で 1 件読む。無ければ null
export async function findPropertyById(id: string): Promise<Property | null> {
  const { data, error } = await db()
    .from("properties")
    .select(
      "id, name, emergency_name, emergency_tel, office_name, office_tel, status",
    )
    .eq("id", id)
    .maybeSingle<PropertyRow>();
  if (error) {
    throw new Error(`properties を読めませんでした: ${error.message}`);
  }
  return data
    ? {
        id: data.id,
        name: data.name,
        emergencyName: data.emergency_name,
        emergencyTel: data.emergency_tel,
        officeName: data.office_name,
        officeTel: data.office_tel,
        status: data.status,
      }
    : null;
}
