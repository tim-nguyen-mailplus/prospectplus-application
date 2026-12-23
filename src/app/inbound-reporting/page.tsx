import type { Metadata } from 'next';
import InboundReportsClientPage from "../../components/inbound-reports-client";

export const metadata: Metadata = {
  title: 'Inbound Leads Reporting',
};

export default function InboundReportsPage() {
  return <InboundReportsClientPage />;
}
