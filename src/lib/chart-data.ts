import type { DashboardData } from '@/lib/user-data';
export function readingSeries(data: DashboardData) {
  return [
    { name: 'Want to read', count: data.counts['want-to-read'] },
    { name: 'Currently reading', count: data.counts['currently-reading'] },
    { name: 'Finished', count: data.counts.finished },
  ];
}
export function ratingSeries(data: DashboardData) {
  return [1, 2, 3, 4, 5].map(rating => ({ rating: String(rating), count: data.ratingDistribution[rating] ?? 0 }));
}
