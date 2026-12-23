import LostCustomersComponent from '@/components/lost-customers/page';

export const metadata = {
  title: 'Lost Customers',
  description: 'Manage and view customers who cancelled their services.',
};

export default function LostCustomersPage() {
  return <LostCustomersComponent />;
}
