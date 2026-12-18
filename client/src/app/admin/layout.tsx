import AdminShell from '@/components/admin/AdminShell';
import { getStaffSession } from '@/lib/auth';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // The role comes from the server-side session, never from a raw cookie value.
  const session = await getStaffSession();

  // No valid session → render the login page bare (the proxy redirects every other admin page).
  if (!session) {
    return <>{children}</>;
  }

  return <AdminShell role={session.role}>{children}</AdminShell>;
}
