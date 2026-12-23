import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Appointment Reporting',
};

export default function AppointmentsReportingRedirectPage() {
  redirect('/appointment-reporting');
}
