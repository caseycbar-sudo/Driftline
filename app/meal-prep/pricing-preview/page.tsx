import { notFound } from "next/navigation";
import ServicePricingPreview from "./ServicePricingPreview";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default function PricingPreviewPage() {
  if (!import.meta.env.DEV) notFound();
  return <ServicePricingPreview />;
}
