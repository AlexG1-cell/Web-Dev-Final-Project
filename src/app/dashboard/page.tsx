// The dashboard route.
//
// The page itself lives in BookMatchPages, which reads the real figures from
// /api/dashboard for whoever is signed in.
import { DashboardPage } from '@/components/BookMatchPages';

export default function Page() {
  return <DashboardPage/>;
}
