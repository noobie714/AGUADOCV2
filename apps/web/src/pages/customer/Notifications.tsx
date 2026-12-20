import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationView } from '@aguadoc/shared';
import { api } from '@/lib/api';
import { Button, Card, Empty, PageHeader, Spinner } from '@/components/ui';
import { formatDate } from '@/lib/format';

export function NotificationsPage({
  title = 'Notifications',
  eyebrow,
}: {
  title?: string;
  eyebrow?: string;
}) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ notifications: NotificationView[] }>('/api/notifications'),
  });

  const markOne = useMutation({
    mutationFn: (id: string) => api(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markAll = useMutation({
    mutationFn: () => api('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (isLoading) return <Spinner />;
  const items = data?.notifications ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        subtitle="Order, payment, and system alerts for your role."
        action={
          items.some((n) => !n.read) ? (
            <Button variant="secondary" onClick={() => markAll.mutate()}>
              Mark all read
            </Button>
          ) : undefined
        }
      />
      {items.length === 0 ? (
        <Empty title="You're all caught up" body="Order, payment, and system alerts will show here." />
      ) : (
        <div className="space-y-2">
          {items.map((n) => (
            <Card
              key={n.id}
              className={`cursor-pointer ${n.read ? 'opacity-70' : '!border-[#cfe0f2] !bg-[#f4f8fc]'}`}
              onClick={() => !n.read && markOne.mutate(n.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted">{n.type}</div>
                  <div className="font-semibold text-[#0a2540]">{n.title}</div>
                  <p className="mt-1 text-sm text-muted">{n.body}</p>
                </div>
                <div className="whitespace-nowrap text-xs text-muted">{formatDate(n.createdAt)}</div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
