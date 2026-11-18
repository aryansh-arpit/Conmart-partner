import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { can } from "@/lib/permissions";
import { CATALOG_COLUMNS, toCsv, workbookBuffer } from "@/lib/tabular";

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !can(user.role, "products.read")) return new NextResponse("Login required", { status: 401 });
  const rows = getSqlite()
    .prepare(
      `SELECT p.sku, p.name, c.name as category, printf('%.2f', v.price_paise / 100.0) as price,
        CASE WHEN v.compare_paise IS NULL THEN '' ELSE printf('%.2f', v.compare_paise / 100.0) END as compare_price,
        p.summary, p.details_html as details, p.brand, v.size, v.grade,
        (SELECT group_concat(url, '|') FROM product_images pi WHERE pi.product_id = p.id) as image_urls,
        CASE WHEN p.enabled = 1 THEN 'true' ELSE 'false' END as enabled,
        printf('%.2f', p.gst_rate_bps / 100.0) as gst_rate,
        p.weight_grams as weight_grams,
        (SELECT COALESCE(SUM(qty),0) FROM inventory i WHERE i.variant_id = v.id) as qty,
        CASE WHEN EXISTS(SELECT 1 FROM inventory i WHERE i.variant_id = v.id AND i.in_stock = 1 AND i.qty > 0) THEN 'true' ELSE 'false' END as in_stock,
        '' as faqs
       FROM products p
       JOIN variants v ON v.id = (SELECT id FROM variants WHERE product_id = p.id ORDER BY id LIMIT 1)
       LEFT JOIN product_categories pc ON pc.product_id = p.id
       LEFT JOIN categories c ON c.id = pc.category_id
       GROUP BY p.id
       ORDER BY p.name`,
    )
    .all() as Record<string, string>[];
  const normalized = rows.map((row) => {
    const record: Record<string, string> = {};
    for (const key of CATALOG_COLUMNS) record[key] = String(row[key] ?? "");
    return record;
  });
  const excel = new URL(request.url).searchParams.get("format") === "xlsx";
  if (excel) {
    return new NextResponse(new Uint8Array(workbookBuffer(normalized)), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": "attachment; filename=conmart-catalog.xlsx",
      },
    });
  }
  return new NextResponse(toCsv(normalized), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-catalog.csv" },
  });
}
