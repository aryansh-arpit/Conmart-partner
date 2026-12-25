import { openReferral } from "@/lib/actions/kaarigar";

export default async function KaarigarReferralPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  await openReferral(code);
}
