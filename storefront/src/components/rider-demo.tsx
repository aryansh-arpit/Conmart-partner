import { RiderDevOtp } from "@/components/rider-tools";
import { showDemoCredentials } from "@/lib/demo-credentials";

export function RiderDemoCredentials() {
  if (!showDemoCredentials()) return null;
  return (
    <>
      <p className="text-sm text-steel">Dev riders 9000000001 bike, 9000000002 loader, 9000000004 e-rickshaw, 9000000003 tempo. PIN 2468. They start offline.</p>
      <RiderDevOtp />
    </>
  );
}
