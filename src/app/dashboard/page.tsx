
'use client';

import { Page } from '@/components/BookMatchPages';
import { readingSeries, ratingSeries } from '@/lib/chart-data';
import type { DashboardData } from '@/lib/user-data';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

const demoData: DashboardData = {
  counts: {
    'want-to-read': 5,
    'currently-reading': 3,
    finished: 4,
  },
  totalSaved: 12,
  totalRated: 6,
  averageRating: 4,
  ratingDistribution: {
    1: 0,
    2: 0,
    3: 2,
    4: 2,
    5: 2,
  },
  recentlySaved: [],
  recommendationsSeen: 0,
};

export default function Dashboard() {
  const statusData = readingSeries(demoData);
  const ratings = ratingSeries(demoData);

  return (
    <Page title="Reading dashboard">
      <p>Demo data - sign-in integration is pending.</p>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded border p-4">
          <p>Total Books</p>
          <h2 className="text-2xl font-bold">
            {demoData.totalSaved}
          </h2>
        </div>

        <div className="rounded border p-4">
          <p>Reading</p>
          <h2 className="text-2xl font-bold">
            {demoData.counts['currently-reading']}
          </h2>
        </div>

        <div className="rounded border p-4">
          <p>Finished</p>
          <h2 className="text-2xl font-bold">
            {demoData.counts.finished}
          </h2>
        </div>
      </div>

      <h2 className="text-xl font-semibold">
        Reading Status
      </h2>

      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={statusData}>
            <XAxis dataKey="name" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="count" fill="#2563eb" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <h2 className="text-xl font-semibold">
        Rating Distribution
      </h2>

      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={ratings}>
            <XAxis dataKey="rating" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="count" fill="#2563eb" />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Page>
  );
}
