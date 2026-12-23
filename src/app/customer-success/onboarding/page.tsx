import { OnboardingRequestsClient } from '@/components/customer-success/onboarding-requests-client';

export const metadata = {
  title: 'Customer Onboarding Requests',
  description: 'Manage signed customer onboarding requests and appointments.',
};

export default function OnboardingRequestsPage() {
  return <OnboardingRequestsClient />;
}
