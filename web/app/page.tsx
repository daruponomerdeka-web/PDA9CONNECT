import Link from 'next/link';
import Dashboard from '@/components/Dashboard';
import { TopBar } from '@/components/ui';

export default function Home() {
  return (
    <div className="w">
      <TopBar right={<Link className="btn" href="/login">Masuk pengurus</Link>} />
      <Dashboard withSearch />
    </div>
  );
}
