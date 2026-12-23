import { AMSettingsDashboard } from '@/components/account-manager/am-settings-dashboard';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Account Manager Settings',
  description: 'Settings dashboard for Account Managers',
};

export default function AccountManagerSettingsPage() {
  return <AMSettingsDashboard />;
}
